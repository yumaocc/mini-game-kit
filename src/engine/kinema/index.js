// Kinema © 2026 Pranshul Chandhok, MIT. See licenses/Kinema-MIT.txt.
// Upstream revision eddcd29d7a0605803a6c26b76871b255e284f076.
import { Hitstop } from './Hitstop.ts'
import { ScreenShake } from './ScreenShake.ts'

/**
 * Flat-ground specialization of Kinema GroundedMode.applyMoveVelocity
 * (src/character/modes/GroundedMode.ts). This adapter keeps velocity in world XZ
 * space and leaves slopes, moving platforms and jumping to the host.
 * step() returns a reused velocity in units per second, not a displacement.
 */
export function createMotor() {
  const velocity = { x: 0, z: 0 }
  const accelLambdaGround = 30
  const stopLambdaGround = 58
  const sideKillLambdaGround = 82
  return {
    reset() {
      velocity.x = velocity.z = 0
    },
    step(dt, x, z, speed) {
      const length = Math.hypot(x, z)
      const hasDir = length > 0.01
      const t = 1 - Math.exp(-(hasDir ? accelLambdaGround : stopLambdaGround) * dt)
      const relVx0 = velocity.x
      const relVz0 = velocity.z
      if (hasDir) {
        const dirX = x / length
        const dirZ = z / length
        const targetSpeed = speed * Math.min(length, 1)
        const tSide = 1 - Math.exp(-sideKillLambdaGround * dt)
        const vParMag0 = relVx0 * dirX + relVz0 * dirZ
        const vPerpX0 = relVx0 - dirX * vParMag0
        const vPerpZ0 = relVz0 - dirZ * vParMag0
        const vParMag = vParMag0 + (targetSpeed - vParMag0) * t
        const vPerpX = vPerpX0 + (0 - vPerpX0) * tSide
        const vPerpZ = vPerpZ0 + (0 - vPerpZ0) * tSide
        velocity.x = dirX * vParMag + vPerpX
        velocity.z = dirZ * vParMag + vPerpZ
      } else {
        velocity.x = relVx0 + (0 - relVx0) * t
        velocity.z = relVz0 + (0 - relVz0) * t
      }
      return velocity
    }
  }
}

/** Advance once per real-time step, even during hitstop. Use returned dt
 * for the simulation and add the offsets to a fresh camera base position. */
export function createFeel() {
  const shake = new ScreenShake()
  let stop = new Hitstop()
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  const frame = { dt: 0, x: 0, z: 0 }
  return {
    hit(amount = 0.5, pauseSeconds = 0.035) {
      if (!reduced?.matches) shake.addTrauma(amount)
      stop.trigger(pauseSeconds)
    },
    step(dt) {
      const offsets = shake.update(dt)
      frame.dt = stop.update(dt) ? 0 : dt
      // Scale the original camera offsets for a wider field of view.
      frame.x = offsets.offsetX * 6
      frame.z = offsets.offsetY * 6
      return frame
    },
    reset() {
      shake.reset()
      stop = new Hitstop()
      frame.dt = frame.x = frame.z = 0
    }
  }
}
