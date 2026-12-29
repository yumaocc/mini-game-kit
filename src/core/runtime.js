import { EventBus } from '@overworld-engine/core'
import { copyData } from './data.js'

// Verify the dependency graph before a plugin can attach listeners or allocate resources.
function order(plugins) {
  const seen = new Map(),
    active = new Set(),
    done = new Set(),
    sorted = []
  for (const plugin of plugins) {
    if (
      !plugin ||
      typeof plugin.id !== 'string' ||
      !/^[a-z][\w.-]*$/i.test(plugin.id) ||
      typeof plugin.setup !== 'function'
    )
      throw new TypeError('Plugin needs id and setup(ctx)')
    if (seen.has(plugin.id)) throw new Error('Duplicate plugin: ' + plugin.id)
    if (
      plugin.requires !== undefined &&
      (!Array.isArray(plugin.requires) || plugin.requires.some((id) => typeof id !== 'string'))
    )
      throw new TypeError('Expected requires to be an array of plugin IDs')
    seen.set(plugin.id, plugin)
  }
  function visit(id) {
    if (done.has(id)) return
    if (active.has(id)) throw new Error('Dependency cycle: ' + [...active, id].join(' -> '))
    if (!seen.has(id)) throw new Error('Missing plugin: ' + id)
    active.add(id)
    const plugin = seen.get(id)
    for (const dep of plugin.requires ?? []) visit(dep)
    active.delete(id)
    done.add(id)
    sorted.push(plugin)
  }
  for (const id of seen.keys()) visit(id)
  return sorted
}

export function createScope(events) {
  let closed = false
  const cleanup = []
  function defer(fn) {
    if (closed) throw new Error('Scope disposed')
    if (typeof fn !== 'function') throw new TypeError('Cleanup must be callable')
    cleanup.push(fn)
    return fn
  }
  function on(event, fn) {
    if (closed) throw new Error('Scope disposed')
    return defer(events.on(event, fn))
  }
  function close() {
    if (closed) return
    closed = true
    const errors = []
    for (const fn of cleanup.reverse()) {
      try {
        fn()
      } catch (err) {
        errors.push(err)
      }
    }
    cleanup.length = 0
    if (errors.length) throw new AggregateError(errors, 'Cleanup failed')
  }
  return { on, defer, close }
}

export function createRuntime({
  id = 'app',
  version = 1,
  plugins = [],
  seed = 1,
  hz = 60,
  maxSteps = 6,
} = {}) {
  if (typeof id !== 'string' || !id || !Number.isSafeInteger(version) || version < 1)
    throw new TypeError('Invalid project identity')
  if (
    !Number.isInteger(hz) ||
    hz < 1 ||
    hz > 1000 ||
    !Number.isInteger(maxSteps) ||
    maxSteps < 1 ||
    maxSteps > 1000
  )
    throw new RangeError('Invalid clock')
  if (!Number.isInteger(seed)) throw new TypeError('Expected an integer seed')
  const events = new EventBus(),
    instances = new Map(),
    scope = createScope(events)
  const step = 1 / hz
  let status = 'ready',
    frame = 0,
    remainder = 0,
    rng = seed >>> 0,
    advancing = false
  function assertLive() {
    if (status === 'disposed') throw new Error('Runtime disposed')
  }
  function lookup(name) {
    if (!instances.has(name)) throw new Error('Plugin unavailable: ' + name)
    return instances.get(name).api
  }
  function get(name) {
    assertLive()
    return lookup(name)
  }
  // State is a single uint32, so restoring a save takes constant time.
  function random() {
    rng = (Math.imul(1664525, rng) + 1013904223) >>> 0
    return rng / 4294967296
  }
  const ctx = Object.freeze({
    id,
    version,
    hz,
    events,
    get: lookup,
    on: scope.on,
    defer: scope.defer,
    random,
    get time() {
      return frame / hz
    },
    get frame() {
      return frame
    },
    get status() {
      return status
    },
  })
  function dispose() {
    if (status === 'disposed') return
    const before = status
    status = 'disposed'
    try {
      events.emit('runtime:disposed', { before })
      scope.close()
    } finally {
      events.clear()
      instances.clear()
    }
  }
  try {
    for (const plugin of order(plugins)) {
      const entry = plugin.setup(ctx)
      if (!entry || typeof entry !== 'object' || typeof entry.then === 'function')
        throw new TypeError(plugin.id + ' setup must synchronously return an object')
      if (typeof entry.dispose === 'function') scope.defer(() => entry.dispose())
      for (const key of ['tick', 'render', 'dispose', 'snapshot', 'restore']) {
        if (entry[key] !== undefined && typeof entry[key] !== 'function')
          throw new TypeError(plugin.id + ' invalid hook: ' + key)
      }
      if (Boolean(entry.snapshot) !== Boolean(entry.restore))
        throw new TypeError(plugin.id + ' must implement both snapshot and restore')
      instances.set(plugin.id, entry)
    }
  } catch (error) {
    try {
      dispose()
    } catch (second) {
      throw new AggregateError([error, second], 'Plugin setup failed')
    }
    throw error
  }
  function change(from, to, event) {
    assertLive()
    if (status !== from) return false
    status = to
    events.emit(event, { time: ctx.time })
    return true
  }
  function advance(seconds) {
    assertLive()
    if (!Number.isFinite(seconds) || seconds < 0)
      throw new RangeError('Expected a nonnegative delta in seconds')
    if (advancing) throw new Error('Reentrant advance')
    if (status !== 'running') return 0
    advancing = true
    let steps = 0
    try {
      remainder += Math.min(seconds, maxSteps * step)
      while (remainder + 1e-12 >= step && steps < maxSteps && status === 'running') {
        remainder = Math.max(0, remainder - step)
        ++frame
        ++steps
        for (const instance of instances.values()) instance.tick?.(step)
      }
      if (status === 'paused') remainder = 0
      if (status === 'running')
        for (const instance of instances.values()) instance.render?.(remainder / step)
      return steps
    } catch (error) {
      remainder = 0
      if (status === 'running') change('running', 'paused', 'runtime:paused')
      throw error
    } finally {
      advancing = false
    }
  }
  function snapshot() {
    assertLive()
    if (advancing) throw new Error('Snapshot only between frames')
    const state = Object.fromEntries(
      [...instances].filter(([, p]) => p.snapshot).map(([id, p]) => [id, p.snapshot()]),
    )
    return copyData({ format: 1, id, version, hz, frame, rng, remainder, state })
  }
  function apply(s) {
    frame = s.frame
    rng = s.rng
    remainder = s.remainder
    for (const [name, entry] of instances) if (entry.restore) entry.restore(s.state[name])
  }
  function restore(raw) {
    const previous = snapshot(),
      s = copyData(raw)
    if (s?.format !== 1 || s.id !== id || s.version !== version || s.hz !== hz)
      throw new Error('Incompatible save identity, format, version or clock')
    if (
      !Number.isSafeInteger(s.frame) ||
      s.frame < 0 ||
      s.rng !== s.rng >>> 0 ||
      !Number.isFinite(s.remainder) ||
      s.remainder < 0 ||
      s.remainder >= step + 1e-12 ||
      !s.state ||
      typeof s.state !== 'object' ||
      Array.isArray(s.state) ||
      Object.keys(s.state).length !== Object.keys(previous.state).length ||
      !Object.keys(previous.state).every((k) => Object.hasOwn(s.state, k))
    )
      throw new Error('Invalid save data or plugin set')
    try {
      apply(s)
    } catch (error) {
      try {
        apply(previous)
      } catch (second) {
        dispose()
        throw new AggregateError([error, second], 'Restore and rollback failed')
      }
      throw error
    }
    events.emit('runtime:restored', { time: ctx.time })
  }
  return Object.freeze({
    id,
    version,
    events,
    get,
    advance,
    snapshot,
    restore,
    dispose,
    start: () => change('ready', 'running', 'runtime:started'),
    pause: () => change('running', 'paused', 'runtime:paused'),
    resume: () => change('paused', 'running', 'runtime:resumed'),
    get status() {
      return status
    },
    get time() {
      return ctx.time
    },
    get frame() {
      return frame
    },
  })
}
