export function createPool({ create, reset, destroy, maxIdle = 32 } = {}) {
  if (
    typeof create !== 'function' ||
    (reset !== undefined && typeof reset !== 'function') ||
    (destroy !== undefined && typeof destroy !== 'function')
  )
    throw new TypeError('Invalid pool callback')
  if (!Number.isSafeInteger(maxIdle) || maxIdle < 0)
    throw new RangeError('Expected nonnegative maxIdle')
  const idle = []
  const active = new Set()
  let closed = false
  function acquire() {
    if (closed) throw new Error('Pool disposed')
    const item = idle.length ? idle.pop() : create()
    if (!item || typeof item !== 'object' || typeof item.then === 'function' || active.has(item))
      throw new TypeError('Expected a new object from pool factory')
    active.add(item)
    return item
  }
  function release(item) {
    if (!active.delete(item)) return false
    if (idle.length < maxIdle) {
      try {
        reset?.(item)
      } catch (error) {
        destroy?.(item)
        throw error
      }
      if (!closed && idle.length < maxIdle) {
        idle.push(item)
        return true
      }
    }
    destroy?.(item)
    return true
  }
  function dispose() {
    if (closed) return
    closed = true
    const items = [...active, ...idle]
    active.clear()
    idle.length = 0
    const errors = []
    for (const item of items) {
      try {
        destroy?.(item)
      } catch (error) {
        errors.push(error)
      }
    }
    if (errors.length) throw new AggregateError(errors, 'Pool cleanup failed')
  }
  return {
    acquire,
    release,
    dispose,
    get active() {
      return active.size
    },
    get idle() {
      return idle.length
    },
  }
}
