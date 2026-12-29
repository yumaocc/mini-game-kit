import { identifier, records } from './records.js'

function checkRadius(value) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError('Invalid interaction radius')
  return value
}

function checkPosition({ x, z }) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) throw new RangeError('Expected finite XZ coordinates')
}

export function interactions({ initial = [], radius = 1 } = {}) {
  checkRadius(radius)
  function target({ id, x, z, radius: range = radius, kind = 'entity', enabled = true }) {
    checkPosition({ x, z })
    if (typeof enabled !== 'boolean') throw new TypeError('Expected boolean enabled')
    return { id: identifier(id), kind: identifier(kind), x, z, radius: checkRadius(range), enabled }
  }
  return {
    id: 'interactions',
    setup(ctx) {
      const instance = records(initial, target)
      function nearest(position) {
        checkPosition(position)
        let best = null
        let distance = Infinity
        for (const entry of instance.api) {
          if (!entry.enabled) continue
          const d = Math.hypot(entry.x - position.x, entry.z - position.z)
          if (d <= entry.radius && d < distance) {
            best = entry
            distance = d
          }
        }
        return best
      }
      function interact(position) {
        const entry = nearest(position)
        if (entry) ctx.events.emit('entity:interact', { kind: entry.kind, id: entry.id })
        return entry
      }
      return { ...instance, api: { ...instance.api, nearest, interact } }
    },
  }
}
