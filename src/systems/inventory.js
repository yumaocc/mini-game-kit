import { identifier, record } from './records.js'

function quantity(n) {
  if (!Number.isSafeInteger(n) || n <= 0) throw new RangeError('Expected a positive safe integer')
  return n
}

export function inventory({ initial = {} } = {}) {
  return {
    id: 'inventory',
    setup(ctx) {
      let items
      function restore(data) {
        items = new Map(Object.entries(record(data)).map(([id, n]) => [identifier(id), quantity(n)]))
      }
      restore(initial)
      const count = (itemId) => items.get(identifier(itemId)) ?? 0
      const read = () => Object.fromEntries(items)
      const api = {
        read,
        count,
        has: (itemId, n = 1) => count(itemId) >= quantity(n),
        add(itemId, n = 1) {
          const total = quantity(count(itemId) + quantity(n))
          items.set(itemId, total)
          ctx.events.emit('item:added', { itemId, quantity: n, total })
          return total
        },
        remove(itemId, n = 1) {
          const total = count(itemId) - quantity(n)
          if (total < 0) return false
          if (total) items.set(itemId, total)
          else items.delete(itemId)
          ctx.events.emit('item:removed', { itemId, quantity: n, total })
          return true
        },
      }
      return { api, snapshot: read, restore }
    },
  }
}
