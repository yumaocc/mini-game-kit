import test from 'node:test'
import assert from 'node:assert/strict'
import { createThreeView, createThreeLoaders, createInput, createAudio } from '../src/h5/index.js'
import { createAssetStore } from '../src/content/index.js'

function emit(node, type, fields = {}) {
  const event = Object.assign(new Event(type, { cancelable: true }), fields)
  node.dispatchEvent(event)
  return event
}
function hostCanvas() {
  const host = Object.assign(new EventTarget(), { devicePixelRatio: 3 })
  const doc = Object.assign(new EventTarget(), { defaultView: host })
  const held = new Set()
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    clientWidth: 360,
    clientHeight: 720,
    style: { touchAction: 'auto' },
    getBoundingClientRect: () => ({ left: 15, top: 25 }),
    setPointerCapture: (id) => held.add(id),
    hasPointerCapture: (id) => held.has(id),
    releasePointerCapture: (id) => held.delete(id),
  })
  return { host, doc, canvas, held }
}

test('view observes CSS size and pixel ratio, borrows the renderer, detaches listeners', () => {
  const { host, canvas } = hostCanvas()
  let disconnected = false,
    observed,
    frames = 0
  host.ResizeObserver = class {
    observe(target) {
      observed = target
    }
    disconnect() {
      disconnected = true
    }
  }
  const sizes = []
  const renderer = {
    setDrawingBufferSize(...args) {
      sizes.push(args)
    },
    render() {
      frames++
    },
  }
  const view = createThreeView({ canvas, renderer })
  assert.equal(observed, canvas)
  assert.equal(view.camera.aspect, 0.5)
  assert.equal(view.resize(0, 0), false)
  view.render()
  emit(host, 'resize')
  host.devicePixelRatio = 1.5
  emit(host, 'resize')
  view.resize(400, 200)
  assert.equal(view.camera.aspect, 2)
  view.dispose()
  view.dispose()
  view.render()
  emit(host, 'resize')
  assert.equal(disconnected, true)
  assert.equal(frames, 1)
  assert.deepEqual(sizes, [
    [360, 720, 2],
    [360, 720, 1.5],
    [400, 200, 1.5],
  ])
})

test('GLB and texture loaders resolve package URLs and free shared GPU resources once', async () => {
  const urls = [],
    disposed = []
  const texture = {
    isTexture: true,
    dispose: () => disposed.push('texture'),
    image: { close: () => disposed.push('bitmap') },
  }
  const material = { map: texture, dispose: () => disposed.push('material') }
  const shared = {
    material: [material, material],
    geometry: { dispose: () => disposed.push('geometry') },
  }
  const root = { traverse: (fn) => fn(shared) }
  const value = { scenes: [root, root] }
  const loaders = createThreeLoaders({
    baseURL: 'https://example.org/data/manifest.json',
    glbLoader: {
      loadAsync: async (url) => {
        urls.push(url)
        return value
      },
    },
    textureLoader: {
      loadAsync: async (url) => {
        urls.push(url)
        return { dispose: () => disposed.push('standalone') }
      },
    },
  })
  const assets = [
    { type: 'glb', id: 'a', src: 'models/a.glb' },
    { type: 'texture', id: 'b', src: 'b.png' },
  ]
  const store = createAssetStore(
    { schemaVersion: 1, id: 'pack', version: 1, assets, scenes: [], data: {} },
    loaders,
  )
  assert.equal(await store.acquire('a'), value)
  await store.acquire('a')
  await store.acquire('b')
  store.release('a')
  assert.deepEqual(disposed, [])
  store.release('a')
  store.dispose()
  assert.deepEqual(urls, ['https://example.org/data/models/a.glb', 'https://example.org/data/b.png'])
  assert.deepEqual(disposed.sort(), ['bitmap', 'geometry', 'material', 'standalone', 'texture'])
})

test('two pointers and keyboard act independently; focus, visibility and suspension reset input', () => {
  const { host, canvas, held, doc } = hostCanvas()
  const input = createInput({
    target: canvas,
    radius: 50,
    actionAt: (x, y) => (x === 180 && y === 100 ? 'accept' : undefined),
  })
  const point = (type, pointerId, clientX, clientY) =>
    emit(canvas, type, { pointerId, clientX, clientY })
  point('pointerdown', 1, 20, 40)
  point('pointermove', 1, 45, 40)
  point('pointerdown', 2, 195, 125)
  assert.deepEqual(input.axes(), { x: 0.5, y: 0 })
  assert.ok(input.down('accept'))
  assert.ok(input.consume('accept'))
  emit(host, 'keydown', { code: 'Space' })
  point('pointerup', 2)
  assert.ok(input.down('accept'))
  assert.equal(input.consume('accept'), false)
  point('pointercancel', 1)
  assert.deepEqual(input.axes(), { x: 0, y: 0 })
  emit(host, 'keyup', { code: 'Space' })
  assert.equal(input.down('accept'), false)
  for (const code of ['KeyW', 'ArrowRight']) assert.ok(emit(host, 'keydown', { code }).defaultPrevented)
  assert.ok(Math.abs(input.axes().x - Math.SQRT1_2) < 1e-9)
  emit(host, 'blur')
  assert.deepEqual(input.axes(), { x: 0, y: 0 })
  point('pointerdown', 3, 195, 125)
  doc.hidden = true
  emit(doc, 'visibilitychange')
  assert.equal(held.size, 0)
  assert.equal(input.consume('accept'), false)
  doc.hidden = false
  input.suspend()
  emit(host, 'keydown', { code: 'Enter' })
  assert.equal(input.down('accept'), false)
  input.resume()
  emit(host, 'keydown', { code: 'Enter' })
  emit(host, 'keyup', { code: 'Enter' })
  assert.equal(input.consume('accept'), true)
  input.dispose()
  assert.equal(canvas.style.touchAction, 'auto')
  assert.equal(emit(host, 'keydown', { code: 'Enter' }).defaultPrevented, false)
})

test('audio decodes on demand, releases on end or stop and keeps a borrowed context open', async () => {
  let resumed = 0,
    stopped = 0,
    disconnected = 0
  const sources = []
  const context = {
    state: 'suspended',
    resume: async () => {
      resumed++
    },
    decodeAudioData: async (bytes) => bytes,
    destination: {},
    createBufferSource() {
      const source = {
        connect() {},
        start() {},
        stop() {
          stopped++
        },
        disconnect() {
          disconnected++
        },
      }
      sources.push(source)
      return source
    },
    createGain: () => ({
      gain: {},
      connect() {},
      disconnect() {
        disconnected++
      },
    }),
  }
  const audio = createAudio({
    context,
    fetcher: async (src) => ({ ok: true, arrayBuffer: async () => src }),
  })
  await audio.unlock()
  assert.equal(resumed, 1)
  const buffer = await audio.load({ src: 'effects/a.wav' })
  assert.equal(buffer, 'effects/a.wav')
  const stop = audio.play(buffer)
  audio.play(buffer, { loop: true, volume: 0.15 })
  sources[0].onended()
  stop()
  audio.dispose()
  audio.dispose()
  assert.equal(stopped, 1)
  assert.equal(disconnected, 4)
  await assert.rejects(audio.unlock(), /disposed/)
})
