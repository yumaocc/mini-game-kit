function duration(ctx, seconds) {
  if (!Number.isFinite(seconds) || seconds < 0 || seconds * ctx.hz > Number.MAX_SAFE_INTEGER)
    throw new RangeError('Invalid duration in seconds')
  return Math.max(1, seconds * ctx.hz)
}

// Work registered during a tick starts on the next tick, even when added by another plugin.
// Keep cancellation handles independent of the callbacks and objects they may outlive.
function queue(ctx) {
  const jobs = new Map()
  function remove(id) {
    const job = jobs.get(id)
    if (!job) return false
    jobs.delete(id)
    job.release?.()
    return true
  }
  function clear() {
    for (const id of jobs.keys()) remove(id)
  }
  ctx.on('runtime:restored', clear)
  function add(run, release) {
    if (ctx.status === 'disposed') throw new Error('Runtime disposed')
    const id = Symbol()
    const cancel = () => remove(id)
    jobs.set(id, { start: ctx.frame, run, release, cancel })
    return cancel
  }
  function tick() {
    for (const [id, job] of jobs) {
      const elapsed = ctx.frame - job.start
      if (elapsed <= 0) continue
      try {
        job.run(elapsed, job.cancel)
      } catch (error) {
        remove(id)
        throw error
      }
    }
  }
  return { add, tick, clear, size: () => jobs.size }
}

export function timers() {
  return {
    id: 'timers',
    setup(ctx) {
      const jobs = queue(ctx)
      function schedule(seconds, fn, count) {
        const period = duration(ctx, seconds)
        if (typeof fn !== 'function') throw new TypeError('Expected timer callback')
        if (count !== Infinity && (!Number.isSafeInteger(count) || count < 1))
          throw new RangeError('Invalid timer count')
        let calls = 0
        return jobs.add((elapsed, cancel) => {
          // Anchor fractional periods to the initial frame to avoid cumulative rounding.
          if (elapsed + 1e-9 < (calls + 1) * period) return
          if (++calls === count) cancel()
          fn(calls)
        })
      }
      const api = {
        after: (seconds, fn) => schedule(seconds, fn, 1),
        every(seconds, fn, count = Infinity) {
          if (seconds <= 0) throw new RangeError('Expected positive interval')
          return schedule(seconds, fn, count)
        },
        clear: jobs.clear,
        get size() {
          return jobs.size()
        },
      }
      return { api, tick: jobs.tick, dispose: jobs.clear }
    },
  }
}

const linear = (t) => t

export function tweens() {
  return {
    id: 'tweens',
    setup(ctx) {
      const jobs = queue(ctx)
      const tracks = new WeakMap()
      function to(target, key, end, seconds, { ease = linear, onComplete } = {}) {
        const frames = duration(ctx, seconds)
        if (!target || typeof target !== 'object' || typeof key !== 'string')
          throw new TypeError('Expected an object and a property name')
        const start = target[key]
        if (!Number.isFinite(start) || !Number.isFinite(end))
          throw new TypeError('Expected finite tween values')
        if (
          typeof ease !== 'function' ||
          (onComplete !== undefined && typeof onComplete !== 'function')
        )
          throw new TypeError('Invalid tween callback')

        const keys = tracks.get(target) ?? new Map()
        tracks.set(target, keys)
        keys.get(key)?.()
        const cancel = jobs.add(
          (elapsed, finish) => {
            if (elapsed + 1e-9 >= frames) {
              target[key] = end
              if (finish()) onComplete?.()
              return
            }
            const t = ease(elapsed / frames)
            if (keys.get(key) !== finish) return
            if (!Number.isFinite(t)) throw new RangeError('Invalid easing result')
            const value = start * (1 - t) + end * t
            if (!Number.isFinite(value)) throw new RangeError('Invalid tween result')
            target[key] = value
          },
          () => keys.delete(key),
        )
        keys.set(key, cancel)
        return cancel
      }
      const api = {
        to,
        clear: jobs.clear,
        get size() {
          return jobs.size()
        },
      }
      return { api, tick: jobs.tick, dispose: jobs.clear }
    },
  }
}
