import test from 'node:test'
import assert from 'node:assert/strict'
import { createRuntime } from '../src/core/index.js'
import { scenes } from '../src/scenes/index.js'
const pack = {
  schemaVersion: 1,
  id: 'test',
  version: 1,
  assets: [
    { id: 'shared', type: 'text', src: 'data/shared.txt' },
    { id: 'slow', type: 'text', src: 'data/slow.txt' },
  ],
  scenes: ['first', 'second', 'late', 'fail'].map((id) => ({
    id,
    assets: id === 'late' ? ['slow'] : ['shared'],
    data: {},
  })),
  data: {},
}
test('Scene loading is transactional, coalesced assets outlive individual scenes and late requests cannot win', async () => {
  const log = []
  let finish
  const wait = new Promise((resolve) => {
    finish = resolve
  })
  const loaders = {
    text: {
      load: async (asset) => {
        log.push('load:' + asset.id)
        if (asset.id === 'slow') await wait
        return asset.id
      },
      dispose: (v) => log.push('dispose:' + v),
    },
  }
  const factory = (ctx) => {
    ctx.on('ping', () => log.push(ctx.sceneId))
    assert.equal(ctx.asset('shared'), 'shared')
    return {
      tick() {
        log.push('tick:' + ctx.sceneId)
      },
    }
  }
  const manager = scenes({
    pack,
    loaders,
    factories: {
      first: factory,
      second: factory,
      late: () => assert.fail('stale'),
      fail: (ctx) => {
        ctx.on('ping', () => assert.fail('leaked subscription'))
        throw new Error('setup failed')
      },
    },
  })
  const r = createRuntime({ plugins: [manager] }),
    router = r.get('scenes')
  r.start()
  assert.equal(await router.open('first'), true)
  await assert.rejects(router.open('fail'), /setup failed/)
  r.advance(1 / 60)
  assert.equal(router.current, 'first')
  assert.equal(r.events.listenerCount('ping'), 1)
  const slow = router.open('late')
  assert.equal(await router.open('second'), true)
  finish()
  assert.equal(await slow, false)
  r.events.emit('ping', {})
  assert.equal(router.current, 'second')
  assert.deepEqual(log, ['load:shared', 'tick:first', 'load:slow', 'dispose:slow', 'second'])
  router.close()
  assert.equal(log.at(-1), 'dispose:shared')
  assert.equal(r.events.listenerCount('ping'), 0)
  r.dispose()
  await assert.rejects(router.open('second'), /disposed/)
})

test('Invalid hooks fail before replacing the current scene and dispose the failed candidate', async () => {
  let disposed = 0
  const r = createRuntime({
    plugins: [
      scenes({
        pack,
        loaders: { text: { load: () => 0 } },
        factories: {
          first: () => ({}),
          fail: () => ({
            tick: true,
            dispose() {
              disposed++
            },
          }),
        },
      }),
    ],
  })
  const router = r.get('scenes')
  await router.open('first')
  await assert.rejects(router.open('fail'), /Invalid scene hook/)
  assert.equal(router.current, 'first')
  assert.equal(disposed, 1)
  r.dispose()
})

test('Cancelling a transition releases acquired resources without waiting for outstanding I/O', async () => {
  const config = structuredClone(pack)
  config.scenes.find((s) => s.id === 'late').assets = ['shared', 'slow']
  const started = Promise.withResolvers(),
    blocked = Promise.withResolvers(),
    released = []
  const r = createRuntime({
    plugins: [
      scenes({
        pack: config,
        loaders: {
          text: {
            async load(asset) {
              if (asset.id === 'slow') {
                started.resolve()
                await blocked.promise
              }
              return asset.id
            },
            dispose: (id) => released.push(id),
          },
        },
        factories: { late: () => assert.fail('stale') },
      }),
    ],
  })
  const router = r.get('scenes')
  const pending = router.open('late')
  await started.promise
  router.close()
  assert.deepEqual(released, ['shared'])
  blocked.resolve()
  assert.equal(await pending, false)
  assert.deepEqual(released, ['shared', 'slow'])
  r.dispose()
})
