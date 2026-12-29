import test from 'node:test'
import assert from 'node:assert/strict'
import { createRuntime } from '../src/core/index.js'
import { timers, tweens, createPool, frameStats } from '../src/common/index.js'

function run(...plugins) {
  const runtime = createRuntime({ hz: 10, plugins })
  runtime.start()
  return runtime
}

test('Timers respect fixed steps, pause and fractional intervals without accumulating drift', () => {
  const r = run(timers())
  const api = r.get('timers')
  const log = []
  const cancel = api.every(0.15, (n) => log.push([r.frame, n]), 4)
  api.after(0.3, () => log.push('once'))
  r.advance(0.15)
  r.pause()
  r.advance(60)
  assert.deepEqual(log, [])
  r.resume()
  r.advance(10)
  assert.equal(r.frame, 7)
  assert.deepEqual(log, [[2, 1], [3, 2], 'once', [5, 3], [6, 4]])
  assert.equal(cancel(), false)
  assert.equal(api.size, 0)
  r.dispose()
})

test('Timers cancel siblings and themselves, defer newly scheduled work and reject bad inputs', () => {
  const r = run(timers())
  const { after, every, clear } = r.get('timers')
  const log = []
  const stop = every(0.001, () => {
    log.push(r.frame)
    assert.ok(cancel())
    assert.ok(stop())
    assert.equal(stop(), false)
    after(0, () => log.push(r.frame))
  })
  const cancel = after(0, assert.fail)
  r.advance(0.2)
  assert.deepEqual(log, [1, 2])
  after(0, clear)
  after(0, assert.fail)
  r.advance(0.1)
  for (const n of [NaN, Infinity, -1]) assert.throws(() => after(n, assert.fail), RangeError)
  assert.throws(() => every(0, assert.fail), RangeError)
  assert.throws(() => every(1, assert.fail, 0.2), RangeError)
  assert.throws(() => after(1, null), TypeError)
  r.dispose()
})

test('Tweens start from the current value, replace only the same field and complete once', () => {
  const r = run(tweens())
  const api = r.get('tweens')
  const target = { x: 0, y: 0 }
  const original = api.to(target, 'x', 8, 0.4, { ease: (t) => t * t, onComplete: assert.fail })
  api.to(target, 'y', 2, 0.4)
  r.advance(0.2)
  r.pause()
  r.advance(5)
  assert.deepEqual(target, { x: 2, y: 1 })
  const log = []
  api.to(target, 'x', 6, 0.2, {
    onComplete() {
      log.push(target.x)
      api.to(target, 'x', -1, 0)
    },
  })
  assert.equal(original(), false)
  assert.equal(api.size, 2)
  r.resume()
  r.advance(0.1)
  assert.equal(target.x, 4)
  r.advance(0.1)
  assert.deepEqual(target, { x: 6, y: 2 })
  r.advance(0.2)
  assert.deepEqual(log, [6])
  assert.equal(target.x, -1)
  assert.equal(api.size, 0)
  r.dispose()
})

test('Invalid replacements preserve the current tween and cancelled work never completes', () => {
  const r = run(tweens())
  const api = r.get('tweens')
  const obj = { x: 1 }
  const stop = api.to(obj, 'x', 3, 0.2, { onComplete: assert.fail })
  assert.throws(() => api.to(obj, 'x', NaN, 1), TypeError)
  assert.throws(() => api.to(obj, 'z', 1, 1), TypeError)
  assert.throws(() => api.to(obj, 'x', 0, -1), RangeError)
  assert.throws(() => api.to(obj, 'x', 0, 1, { ease: false }), TypeError)
  r.advance(0.1)
  assert.ok(stop())
  r.advance(0.2)
  assert.equal(obj.x, 2)
  r.dispose()
})

test('Errors remove only failed work and propagate through runtime pause', () => {
  const r = run(timers(), tweens())
  const obj = { x: 1 }
  r.get('timers').every(0.1, () => {
    throw new Error('callback')
  })
  r.get('tweens').to(obj, 'x', 2, 1, { ease: () => NaN })
  assert.throws(() => r.advance(0.1), /callback/)
  assert.equal(r.status, 'paused')
  assert.equal(r.get('timers').size, 0)
  r.resume()
  assert.throws(() => r.advance(0.1), /easing/)
  assert.equal(r.get('tweens').size, 0)
  assert.equal(obj.x, 1)
  r.dispose()
})

test('Transient work is per runtime and clears on successful restore or disposal', () => {
  const plugins = [timers(), tweens()]
  const a = run(...plugins),
    b = run(...plugins)
  const target = { x: 0 }
  for (const r of [a, b]) {
    r.get('timers').after(0.1, assert.fail)
    r.get('tweens').to(target, 'x', 1, 1)
  }
  const saved = a.snapshot()
  assert.deepEqual(saved.state, {})
  assert.throws(() => a.restore({ ...saved, hz: 5 }))
  assert.equal(a.get('timers').size, 1)
  a.restore(saved)
  a.advance(0.1)
  assert.equal(target.x, 0)
  assert.equal(a.get('tweens').size, 0)
  const t = b.get('timers'),
    w = b.get('tweens')
  assert.equal(t.size, 1)
  assert.equal(w.size, 1)
  b.dispose()
  assert.equal(t.size + w.size, 0)
  assert.throws(() => t.after(0, assert.fail), /disposed/)
  assert.throws(() => w.to(target, 'x', 2, 1), /disposed/)
  a.dispose()
})

test('Pool reuses reset objects, bounds idle capacity and destroys all items with its scope', () => {
  const removed = []
  const r = run({
    id: 'resources',
    setup(ctx) {
      const pool = createPool({
        create: () => ({ x: 0 }),
        reset(item) {
          item.x = 0
        },
        destroy: (item) => removed.push(item),
        maxIdle: 1,
      })
      ctx.defer(pool.dispose)
      return { api: pool }
    },
  })
  const pool = r.get('resources')
  const a = pool.acquire(),
    b = pool.acquire()
  a.x = 1
  assert.ok(pool.release(a))
  assert.equal(pool.release(a), false)
  assert.equal(pool.release({}), false)
  assert.ok(pool.release(b))
  assert.equal(removed[0], b)
  assert.equal(pool.acquire(), a)
  assert.equal(a.x, 0)
  const c = pool.acquire()
  pool.release(c)
  assert.deepEqual([pool.active, pool.idle], [1, 1])
  r.dispose()
  pool.dispose()
  assert.equal(new Set(removed).size, 3)
  assert.equal(removed.length, 3)
  assert.equal(pool.release(a), false)
  assert.throws(() => pool.acquire(), /disposed/)
})

test('Pool validates its factory and continues disposal after a failed cleanup', () => {
  assert.throws(() => createPool({ create: () => ({}), maxIdle: -1 }), RangeError)
  assert.throws(() => createPool({ create: () => null }).acquire(), TypeError)
  const shared = {}
  const p = createPool({ create: () => shared, maxIdle: 0 })
  p.acquire()
  assert.throws(() => p.acquire(), TypeError)
  p.release(shared)
  assert.equal(p.idle, 0)
  p.dispose()
  let destroyed = 0
  const q = createPool({
    create: () => ({}),
    reset() {
      throw new Error('reset')
    },
    destroy() {
      if (++destroyed === 2) throw new Error('destroy')
    },
  })
  assert.throws(() => q.release(q.acquire()), /reset/)
  assert.equal(q.active + q.idle, 0)
  q.acquire()
  q.acquire()
  assert.throws(q.dispose, AggregateError)
  assert.equal(destroyed, 3)
})

test('Frame metrics separate host calls and simulation steps and exclude paused intervals', () => {
  let ms = 0
  const r = run(frameStats({ now: () => ms }))
  const stats = r.get('frameStats')
  const empty = { steps: 0, frames: 0, frameMs: null, maxFrameMs: null, fps: null }
  r.advance(0.2)
  ms += 30
  r.advance(0)
  r.pause()
  ms += 10000
  r.resume()
  r.advance(0)
  ms += 10
  r.advance(0.1)
  assert.deepEqual(stats.read(), { steps: 3, frames: 4, frameMs: 10, maxFrameMs: 30, fps: 50 })
  r.restore(r.snapshot())
  assert.deepEqual(stats.read(), empty)
  r.dispose()
  const other = run(frameStats())
  other.advance(0.1)
  assert.deepEqual(other.get('frameStats').read(), { ...empty, frames: 1, steps: 1 })
  other.dispose()
})
