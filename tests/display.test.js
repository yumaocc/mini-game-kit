import test from 'node:test'
import assert from 'node:assert/strict'
import { createDisplay, displayPlugin } from '../src/render/index.js'
import { createRuntime } from '../src/core/index.js'
import { createAudio } from '../src/h5/audio.js'

function container() {
  const children = new Set()
  return {
    children,
    clientWidth: 100,
    clientHeight: 60,
    appendChild: (el) => children.add(el),
    ownerDocument: {
      createElement() {
        return {
          style: {},
          remove() {
            children.delete(this)
          },
        }
      },
    },
  }
}
function moduleFor(log, id) {
  return {
    createView({ canvas }) {
      return {
        canvas,
        render: () => log.push('render ' + id),
        dispose: () => log.push('dispose ' + id),
        resize: (w, h) => log.push([w, h]),
      }
    },
  }
}
test('No renderer allocated on setup, last asynchronous view wins and runtime owns its cleanup', async () => {
  const host = container(),
    log = [],
    slow = Promise.withResolvers()
  const runtime = createRuntime({
    plugins: [
      displayPlugin({
        host,
        loaders: {
          first: () => moduleFor(log, 'first'),
          slow: () => ({ createView: () => slow.promise }),
          second: () => moduleFor(log, 'second'),
        },
      }),
    ],
  })
  runtime.start()
  const display = runtime.get('display')
  runtime.advance(0.02)
  assert.equal(display.mode, null)
  assert.equal(host.children.size, 0)
  const first = await display.show('first')
  const late = display.show('slow')
  await Promise.resolve()
  runtime.advance(0.02)
  const next = await display.show('second')
  assert.notEqual(first.canvas, next.canvas)
  slow.resolve(moduleFor(log, 'late').createView({ canvas: {} }))
  assert.equal(await late, null)
  assert.equal(display.view, next)
  assert.equal(host.children.size, 1)
  runtime.dispose()
  assert.equal(host.children.size, 0)
  assert.deepEqual(log, [
    [100, 60],
    'render first',
    [100, 60],
    'dispose first',
    'dispose late',
    'dispose second',
  ])
  await assert.rejects(display.show('first'), /disposed/)
})

test('Missing engines and failed imports or resize keep the prior canvas and release candidates', async () => {
  const host = container(),
    log = []
  const d = createDisplay({
    host,
    loaders: {
      working: () => moduleFor(log, 'ok'),
      unavailable: async () => {
        throw new Error('network')
      },
      invalid: () => ({
        createView: () => ({
          dispose: () => log.push('cleanup'),
          render() {},
          resize() {
            throw new Error('invalid')
          },
        }),
      }),
    },
  })
  const first = await d.show('working')
  await assert.rejects(d.show('constructor'), /not included/)
  await assert.rejects(d.show('unavailable'), /network/)
  await assert.rejects(d.show('invalid'), /invalid/)
  assert.equal(d.view, first)
  assert.ok(host.children.has(first.canvas))
  assert.equal(log.at(-1), 'cleanup')
  d.close()
  d.close()
  assert.equal(d.mode, null)
  assert.equal(host.children.size, 0)
  d.dispose()
})

test('Master volume and mute affect current and future sources without altering relative volumes', () => {
  const levels = []
  const audio = createAudio({
    context: {
      createBufferSource: () => ({ connect() {}, disconnect() {}, start() {}, stop() {} }),
      createGain() {
        const gain = {}
        levels.push(gain)
        return { gain, connect() {}, disconnect() {} }
      },
    },
  })
  audio.play({}, { volume: 0.4 })
  audio.setVolume(0.5)
  assert.equal(levels[0].value, 0.2)
  audio.setMuted(true)
  audio.play({})
  assert.deepEqual(
    levels.map((g) => g.value),
    [0, 0],
  )
  audio.setMuted(false)
  assert.deepEqual(
    levels.map((g) => g.value),
    [0.2, 0.5],
  )
  assert.throws(() => audio.setVolume(-1))
  audio.dispose()
})

test('Superseded import failures cannot close or interrupt a newer view', async () => {
  const failed = Promise.withResolvers()
  const d = createDisplay({
    host: container(),
    loaders: { old: () => failed.promise, current: () => moduleFor([], 'ok') },
  })
  const stale = d.show('old')
  const next = await d.show('current')
  failed.reject(new Error('stale request'))
  assert.equal(await stale, null)
  assert.equal(d.view, next)
  d.dispose()
})

test('Web resource loaders share the store lifecycle and preserve HTTP failures', async () => {
  const { createWebLoaders } = await import('../src/h5/assets.js')
  const { createAssetStore } = await import('../src/content/index.js')
  let closed = 0
  const loaders = createWebLoaders({
    baseURL: 'https://example.invalid/kit/content.json',
    fetcher: async (url) => {
      assert.ok(url.startsWith('https://example.invalid/kit/'))
      return url.endsWith('absent') ? new Response('', { status: 404 }) : new Response('{"a":1}')
    },
    decodeImage: async (blob) => ({ size: blob.size, close: () => closed++ }),
  })
  const pack = {
    schemaVersion: 1,
    id: 'data',
    version: 1,
    data: {},
    scenes: [],
    assets: ['image', 'json', 'text'].map((type) => ({ id: type, type, src: type })),
  }
  const store = createAssetStore(pack, loaders)
  assert.deepEqual(await store.acquire('json'), { a: 1 })
  assert.equal(await store.acquire('text'), '{"a":1}')
  const image = await store.acquire('image')
  assert.equal(image.size, 7)
  store.dispose()
  assert.equal(closed, 1)
  await assert.rejects(loaders.image.load({ src: 'absent' }), /404/)
})
