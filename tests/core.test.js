import test from 'node:test'
import assert from 'node:assert/strict'
import { createRuntime, createLoop, createSaves, memoryStorage } from '../src/core/index.js'
import { createMover, feedback } from '../src/adapters/kinema.js'
import { quests } from '../src/adapters/overworld.js'

test('Plugin graph checks missing, duplicate and cyclic ids before setup', () => {
  const a = { id: 'a', setup: () => assert.fail('unexpected side effects') }
  assert.throws(() => createRuntime({ plugins: [a, a] }), /Duplicate/)
  assert.throws(() => createRuntime({ plugins: [{ ...a, requires: ['b'] }] }), /Missing/)
  assert.throws(
    () =>
      createRuntime({
        plugins: [
          { ...a, requires: ['b'] },
          { ...a, id: 'b', requires: ['a'] },
        ],
      }),
    /cycle/,
  )
})
test('Setup failure unwinds resources in reverse order and removes listeners', () => {
  const log = []
  let events
  const a = {
    id: 'a',
    setup(ctx) {
      events = ctx.events
      ctx.on('a', () => log.push(9))
      return { api: 42, dispose: () => log.push(2) }
    },
  }
  const b = {
    id: 'b',
    requires: ['a'],
    setup(ctx) {
      assert.equal(ctx.get('a'), 42)
      ctx.defer(() => log.push(1))
      throw new Error('expected')
    },
  }
  assert.throws(() => createRuntime({ plugins: [b, a] }), /expected/)
  events.emit('a', {})
  assert.deepEqual(log, [1, 2])
})
test('Step cap, fractional delta, pause, cleanup and independent runtimes', () => {
  const log = []
  const factory = () =>
    createRuntime({
      hz: 10,
      maxSteps: 3,
      plugins: [
        {
          id: 'time',
          setup(ctx) {
            return { tick: (dt) => log.push([dt, ctx.frame]), dispose: () => log.push('disposed') }
          },
        },
      ],
    })
  const a = factory(),
    b = factory()
  assert.equal(a.advance(1), 0)
  a.start()
  assert.equal(a.advance(0.05), 0)
  assert.equal(a.advance(0.05), 1)
  assert.deepEqual(log, [[0.1, 1]])
  assert.equal(a.advance(100), 3)
  a.pause()
  assert.equal(a.advance(0.3), 0)
  a.resume()
  a.advance(0.1)
  assert.equal(a.frame, 5)
  assert.equal(a.time, 0.5)
  assert.equal(b.frame, 0)
  a.dispose()
  a.dispose()
  assert.equal(log.length, 6)
  assert.throws(() => a.advance(0.1), /disposed/)
  b.dispose()
})
test('Injectable frame loop resets on visibility and honors manual pause', () => {
  const visibility = new EventTarget()
  const frames = new Map()
  let seq = 0
  const fire = (ms) => {
    const [[id, fn]] = [...frames]
    frames.delete(id)
    fn(ms)
  }
  const vis = (hidden) => {
    visibility.hidden = hidden
    visibility.dispatchEvent(new Event('visibilitychange'))
  }
  const a = createRuntime()
  const loop = createLoop(a, {
    request(fn) {
      frames.set(++seq, fn)
      return seq
    },
    cancel: (i) => frames.delete(i),
    visibility,
  })
  a.start()
  fire(0)
  fire(50)
  assert.equal(a.frame, 3)
  vis(true)
  assert.equal(frames.size, 0)
  vis(false)
  fire(30000)
  assert.equal(a.frame, 3)
  a.pause()
  vis(true)
  vis(false)
  assert.equal(frames.size, 0)
  a.resume()
  assert.equal(frames.size, 1)
  a.dispose()
  assert.equal(frames.size, 0)
  loop.dispose()
})
const counter = (id) => ({
  id,
  setup(ctx) {
    let n = 0
    return {
      api: {
        get value() {
          return n
        },
      },
      tick() {
        n = ctx.random()
      },
      snapshot: () => n,
      restore(x) {
        if (typeof x !== 'number') throw new Error('Invalid number')
        n = x
      },
    }
  },
})
test('Snapshots restore clock, random sequence and all participants or roll back', () => {
  const a = createRuntime({ plugins: [counter('a'), counter('b')] })
  a.start()
  a.advance(0.031)
  const before = a.snapshot()
  a.advance(0.055)
  const expected = a.snapshot()
  a.restore(before)
  a.advance(0.055)
  assert.deepEqual(a.snapshot(), expected)
  const bad = structuredClone(before)
  bad.state.b = null
  assert.throws(() => a.restore(bad), /Invalid number/)
  assert.deepEqual(a.snapshot(), expected)
  assert.throws(() => a.restore({ ...before, version: 2 }), /Incompatible/)
  a.dispose()
})
test('Save slots isolate project namespaces and reject corrupted JSON', () => {
  const storage = memoryStorage()
  const a = createRuntime({ id: 'a' }),
    b = createRuntime({ id: 'b' })
  const s = createSaves(a, { storage })
  a.start()
  a.advance(0.1)
  s.save()
  a.advance(0.1)
  assert.equal(createSaves(b, { storage }).load(), false)
  assert.equal(s.load('other'), false)
  assert.equal(s.load(), true)
  assert.equal(a.frame, 6)
  storage.setItem('mini:a:default', '}')
  assert.throws(() => s.load(), SyntaxError)
  assert.equal(a.frame, 6)
  s.remove()
  assert.equal(s.load(), false)
  a.dispose()
  b.dispose()
})
test('Overworld: filtered events, reward once, chained objectives and restore subscriptions', () => {
  let n = 0
  const plugin = quests({
    definitions: [
      {
        id: 'a',
        autoStart: true,
        objectives: [{ id: 'o', target: 2, trigger: { event: 'test:one', filter: { ok: true } } }],
        chainNext: ['b'],
      },
      {
        id: 'b',
        objectives: [{ id: 'o', target: 1, trigger: { event: 'test:two' } }],
        rewards: [{ type: 'notify' }],
      },
    ],
    effects: {
      notify() {
        n++
      },
    },
  })
  const a = createRuntime({ plugins: [plugin] }),
    b = createRuntime({ plugins: [plugin] })
  const api = a.get('quests')
  a.events.emit('test:one', { ok: false })
  a.events.emit('test:one', { ok: true })
  const s = a.snapshot()
  assert.ok(api.active('a'))
  a.events.emit('test:one', { ok: true })
  assert.ok(api.active('b'))
  a.restore(s)
  assert.ok(api.active('a'))
  assert.ok(!api.active('b'))
  a.events.emit('test:one', { ok: true })
  a.events.emit('test:two', {})
  a.events.emit('test:two', {})
  assert.equal(n, 1)
  assert.ok(api.completed('b'))
  assert.ok(b.get('quests').active('a'))
  a.dispose()
  b.dispose()
})
test('Kinema: thin wall collision, normalized diagonal and instance-local shake', () => {
  const mover = createMover({
    speed: 18,
    radius: 0.25,
    obstacles: [{ minX: 0.5, maxX: 0.55, minZ: -1, maxZ: 1 }],
  })
  const p = { x: 0, z: 0 }
  mover.step(p, { x: 1, z: 0.05 }, 0.12)
  assert.equal(p.x, 0.25)
  assert.ok(p.z > 0)
  const a = createRuntime({ plugins: [feedback()] })
  a.start()
  a.get('feedback').hit(0.8, 0.04)
  a.advance(1 / 60)
  assert.equal(a.get('feedback').frame.dt, 0)
  a.advance(0.1)
  assert.ok(a.get('feedback').frame.dt > 0)
  a.dispose()
})

test('A failed simulation step pauses once and leaves a restorable clock', () => {
  const r = createRuntime({
    plugins: [
      {
        id: 'thrower',
        setup() {
          return {
            tick() {
              throw new Error('failed')
            },
          }
        },
      },
    ],
  })
  let paused = 0
  r.events.on('runtime:paused', () => paused++)
  r.start()
  assert.throws(() => r.advance(0.2), /failed/)
  assert.equal(paused, 1)
  assert.equal(r.status, 'paused')
  r.restore(r.snapshot())
  assert.equal(r.frame, 1)
  r.dispose()
})

test('Dependencies remain accessible when a dependent module is being torn down', () => {
  const log = []
  const parent = {
    id: 'parent',
    setup() {
      return {
        api: 42,
        dispose() {
          log.push('last')
        },
      }
    },
  }
  const child = {
    id: 'child',
    requires: ['parent'],
    setup(ctx) {
      return {
        dispose() {
          log.push(ctx.get('parent'))
        },
      }
    },
  }
  createRuntime({ plugins: [child, parent] }).dispose()
  assert.deepEqual(log, [42, 'last'])
})

test('Snapshots reject non-JSON fields without invoking accessors or implicit converters', () => {
  let called = false
  for (const value of [
    new Date(),
    {
      toJSON() {
        called = true
      },
    },
    {
      get value() {
        called = true
        return 0
      },
    },
  ]) {
    const runtime = createRuntime({
      plugins: [{ id: 'data', setup: () => ({ snapshot: () => value, restore() {} }) }],
    })
    assert.throws(() => runtime.snapshot(), TypeError)
    runtime.dispose()
  }
  assert.equal(called, false)
})

test('Quest progress rejects invalid increments and cannot activate inherited names', () => {
  const r = createRuntime({
    plugins: [
      quests({ definitions: [{ id: 'q', autoStart: true, objectives: [{ id: 'v', target: 1 }] }] }),
    ],
  })
  const q = r.get('quests')
  assert.equal(q.active('constructor'), false)
  assert.equal(q.start('constructor'), false)
  assert.throws(() => q.advance('q', 'v', NaN), /progress/)
  assert.equal(q.read().active.q.objectives.v.current, 0)
  r.dispose()
})
