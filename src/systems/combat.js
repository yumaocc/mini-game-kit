import { identifier } from './records.js'

export function combat({ cooldown = 0 } = {}) {
  return {
    id: 'combat',
    requires: ['actors'],
    setup(ctx) {
      const actors = ctx.get('actors')
      if (!Number.isFinite(cooldown) || cooldown < 0) throw new RangeError('Invalid cooldown')
      // First whole simulation step at or beyond the requested interval.
      const steps = Math.floor(cooldown * ctx.hz)
      const duration = steps + Number(steps / ctx.hz < cooldown)
      if (!Number.isSafeInteger(duration)) throw new RangeError('Cooldown too long')
      let deadlines = new Map()

      function apply(action, targetId, amount, { sourceId = null } = {}) {
        const target = actors.get(targetId)
        if (!target) throw new Error('Unknown target: ' + targetId)
        if (sourceId !== null) identifier(sourceId)
        if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('Expected a positive amount')
        const key = action + ':' + (sourceId ?? targetId)
        if (deadlines.get(key) > ctx.frame) return 0
        const hp =
          action === 'damage'
            ? Math.max(0, target.hp - amount)
            : Math.min(target.maxHp, target.hp + amount)
        const actual = Math.abs(hp - target.hp)
        if (!actual) return 0

        if (!Number.isSafeInteger(ctx.frame + duration))
          throw new RangeError('Cooldown deadline overflow')
        actors.update(targetId, { hp })
        if (duration) deadlines.set(key, ctx.frame + duration)
        // Publish only after both changes so synchronous listeners see the new state.
        const event = Object.freeze({ targetId, sourceId, amount: actual, hp })
        ctx.events.emit('combat:' + action, event)
        if (hp === 0) ctx.events.emit('combat:defeated', event)
        return actual
      }

      return {
        api: {
          damage: (id, amount, options) => apply('damage', id, amount, options),
          heal: (id, amount, options) => apply('heal', id, amount, options),
        },
        tick() {
          for (const [key, frame] of deadlines) if (frame <= ctx.frame) deadlines.delete(key)
        },
        snapshot: () => [...deadlines].filter(([, frame]) => frame > ctx.frame),
        restore(values) {
          if (!Array.isArray(values)) throw new TypeError('Expected a cooldown array')
          const next = new Map()
          for (const pair of values) {
            if (!Array.isArray(pair) || pair.length !== 2) throw new Error('Invalid cooldown entry')
            const [key, frame] = pair
            if (
              typeof key !== 'string' ||
              !/^(damage|heal):\s*\S/.test(key) ||
              next.has(key) ||
              !Number.isSafeInteger(frame) ||
              frame <= ctx.frame ||
              frame > ctx.frame + duration
            ) {
              throw new Error('Invalid cooldown entry')
            }
            next.set(key, frame)
          }
          deadlines = next
        },
      }
    },
  }
}
