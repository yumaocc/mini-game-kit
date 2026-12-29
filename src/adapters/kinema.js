import { createMotor, createFeel } from '../engine/kinema/index.js'
export { createMotor, createFeel }
// Optional per-instance feedback. Consumers decide which actions pause during hitstop.
export function feedback() {
  return {
    id: 'feedback',
    setup() {
      const feel = createFeel()
      let frame = { x: 0, z: 0, dt: 0 }
      return {
        api: {
          hit: feel.hit,
          get frame() {
            return frame
          },
          reset() {
            feel.reset()
            frame = { x: 0, z: 0, dt: 0 }
          },
        },
        tick(dt) {
          frame = feel.step(dt)
        },
        dispose: feel.reset,
      }
    },
  }
}

// Kinematic circle in the XZ plane. AABBs are static obstacles, movement slides along edges.
// Caller owns the transform and may substitute a different resolver for other physics models.
export function createMover({ speed = 5, radius = 0.4, bounds = null, obstacles = [] } = {}) {
  if (!Number.isFinite(speed) || speed <= 0 || !Number.isFinite(radius) || radius <= 0)
    throw new RangeError('Invalid speed or collision radius')
  for (const b of [...obstacles, ...(bounds ? [bounds] : [])]) {
    if (![b.minX, b.minZ, b.maxX, b.maxZ].every(Number.isFinite) || b.minX >= b.maxX || b.minZ >= b.maxZ)
      throw new RangeError('Invalid AABB')
  }
  if (bounds && (bounds.maxX - bounds.minX < radius * 2 || bounds.maxZ - bounds.minZ < radius * 2))
    throw new RangeError('Bounds too small')
  const motor = createMotor()
  function move(p, axis, other, min, max, low, high, delta) {
    if (!delta) return
    let next = p[axis] + delta
    if (bounds) next = Math.min(bounds[max] - radius, Math.max(bounds[min] + radius, next))
    for (const box of obstacles) {
      const gap = Math.max(box[low] - p[other], 0, p[other] - box[high])
      if (gap >= radius) continue
      const edge = Math.sqrt(radius * radius - gap * gap)
      if (delta > 0 && p[axis] <= box[min] - edge + 1e-9) next = Math.min(next, box[min] - edge)
      if (delta < 0 && p[axis] >= box[max] + edge - 1e-9) next = Math.max(next, box[max] + edge)
    }
    p[axis] = next
  }
  return {
    reset: motor.reset,
    step(p, input, dt) {
      if (![p.x, p.z, input.x, input.z, dt].every(Number.isFinite) || dt < 0)
        throw new RangeError('Invalid movement input')
      const velocity = motor.step(dt, input.x, input.z, speed)
      move(p, 'x', 'z', 'minX', 'maxX', 'minZ', 'maxZ', velocity.x * dt)
      move(p, 'z', 'x', 'minZ', 'maxZ', 'minX', 'maxX', velocity.z * dt)
      return p
    },
  }
}
