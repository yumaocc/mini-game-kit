import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createAssetStore, validatePack } from '../src/content/index.js'

const pack = () => ({
  schemaVersion: 1,
  id: 'test',
  version: 1,
  assets: [{ id: 'a', type: 'text', src: 'data/a.txt' }],
  scenes: [{ id: 's', assets: ['a'], data: { values: [false, 0, null, '中文'] } }],
  data: {},
})

test('Empty and populated JSON packs validate without mutations', () => {
  const empty = Object.freeze({ ...pack(), scenes: [], assets: [] })
  assert.equal(validatePack(empty), empty)
  const input = pack(),
    before = structuredClone(input)
  assert.equal(validatePack(input), input)
  assert.deepEqual(input, before)
})

test('Pack and scene shape, unique ids and references report the field path', () => {
  for (const [change, path] of [
    [(p) => (p.version = 0), '$.version'],
    [(p) => (p.version = 1.1), '$.version'],
    [(p) => (p.schemaVersion = 2), '$.schemaVersion'],
    [(p) => (p.id = ''), '$.id'],
    [(p) => (p.assets = {}), '$.assets'],
    [(p) => (p.scenes = null), '$.scenes'],
    [(p) => (p.data = []), '$.data'],
    [(p) => (p.extra = true), '$.extra'],
    [(p) => delete p.assets[0].type, '$.assets[0].type'],
    [(p) => p.assets.push({ ...p.assets[0], src: 'data/b.txt' }), '$.assets[1].id'],
    [(p) => p.scenes.push({ ...p.scenes[0] }), '$.scenes[1].id'],
    [(p) => p.scenes[0].assets.push('a'), '$.scenes[0].assets[1]'],
    [(p) => p.scenes[0].assets.push('x'), '$.scenes[0].assets[1]'],
    [(p) => (p.scenes[0].data = 1), '$.scenes[0].data'],
    [(p) => (p.data.f = () => {}), '$.data.f'],
    [(p) => (p.data.loop = p), '$.data.loop'],
    [(p) => (p.data.bad = NaN), '$.data.bad'],
    [(p) => (p.data.arr = Array(1)), '$.data.arr[0]'],
    [(p) => (p.data.obj = new Map()), '$.data.obj'],
    [
      (p) => Object.defineProperty(p.data, 'getter', { enumerable: true, get: () => assert.fail() }),
      '$.data.getter',
    ],
  ]) {
    const p = pack()
    change(p)
    assert.throws(
      () => validatePack(p),
      (error) => error instanceof TypeError && error.message.startsWith(path + ':'),
    )
  }
})

test('Runtime and published schema accept only relative package asset paths', () => {
  const schema = JSON.parse(readFileSync(new URL('../src/content/pack.schema.json', import.meta.url)))
  const src = new RegExp(schema.$defs.asset.properties.src.pattern)
  assert.equal(src.test(pack().assets[0].src), true)
  for (const value of [
    '',
    '../escape',
    '/root',
    './local',
    'x/../y',
    'file:///x',
    'data:text/plain,ok',
    'https://host/x',
    '//cdn/x',
    'a//x',
    'a?b',
    'a#b',
    'a\\b',
    'x/%2e%2e/y',
    'a\n',
  ]) {
    const p = pack()
    p.assets[0].src = value
    assert.throws(() => validatePack(p), /assets\[0\]\.src/)
    assert.equal(src.test(value), false)
  }
})

test('One request per store and id, with balanced cleanup and immutable declarations', async () => {
  const p = pack()
  const loaded = [],
    released = []
  const loaders = {
    text: {
      async load(asset) {
        loaded.push(asset.src)
        return { asset }
      },
      dispose(value) {
        released.push(value)
      },
    },
  }
  const store = createAssetStore(p, loaders)
  const other = createAssetStore(p, loaders)
  p.assets[0].src = '../escape'
  const [a, b] = await Promise.all([store.acquire('a'), store.acquire('a')])
  assert.equal(a, b)
  assert.equal(await store.acquire('a'), a)
  const c = await other.acquire('a')
  assert.notEqual(c, a)
  assert.deepEqual(loaded, ['data/a.txt', 'data/a.txt'])
  store.release('a')
  store.release('a')
  assert.deepEqual(released, [])
  store.release('a')
  store.release('a')
  assert.deepEqual(released, [a])
  const d = await store.acquire('a')
  assert.notEqual(d, a)
  store.dispose()
  store.dispose()
  other.dispose()
  assert.deepEqual(released, [a, d, c])
  await assert.rejects(store.acquire('a'), /disposed/)
})

test('Concurrent failure rolls back all refs and the next acquire retries', async () => {
  let loads = 0,
    releases = 0
  const store = createAssetStore(pack(), {
    text: {
      load() {
        if (++loads === 1) throw new Error('failed')
        return Promise.resolve(0)
      },
      dispose(value) {
        assert.equal(value, 0)
        releases++
      },
    },
  })
  await Promise.all([
    assert.rejects(store.acquire('a'), /failed/),
    assert.rejects(store.acquire('a'), /failed/),
  ])
  assert.equal(loads, 1)
  assert.equal(await store.acquire('a'), 0)
  store.release('a')
  assert.equal(loads, 2)
  assert.equal(releases, 1)
})

test('Unknown assets, missing loaders and inherited loader keys are rejected', async () => {
  const store = createAssetStore(pack(), Object.create({ text: { load: () => assert.fail() } }))
  await assert.rejects(store.acquire('x'), /Unknown asset/)
  await assert.rejects(store.acquire('a'), /Missing loader/)
})

test('Late completions after disposal reject all callers and release exactly once', async () => {
  const work = Promise.withResolvers(),
    started = Promise.withResolvers(),
    released = []
  const store = createAssetStore(pack(), {
    text: {
      load() {
        started.resolve()
        return work.promise
      },
      dispose(value) {
        released.push(value)
      },
    },
  })
  const results = Promise.all([
    assert.rejects(store.acquire('a'), /disposed/),
    assert.rejects(store.acquire('a'), /disposed/),
  ])
  await started.promise
  store.dispose()
  work.resolve('value')
  await results
  store.dispose()
  assert.deepEqual(released, ['value'])
})

test('A throwing disposer cannot prevent remaining cleanup', async () => {
  const p = pack()
  p.assets.push({ id: 'b', type: 'text', src: 'data/b.txt' })
  const released = []
  const store = createAssetStore(p, {
    text: {
      load: async ({ id }) => id,
      dispose(value) {
        released.push(value)
        if (value === 'a') throw new Error('failed')
      },
    },
  })
  await store.acquire('a')
  await store.acquire('b')
  assert.throws(store.dispose, AggregateError)
  store.dispose()
  assert.deepEqual(released, ['a', 'b'])
})
