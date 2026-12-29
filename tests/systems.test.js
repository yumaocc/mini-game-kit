import test from 'node:test'
import assert from 'node:assert/strict'
import { createRuntime } from '../src/core/index.js'
import { actors, combat, interactions, inventory } from '../src/systems/index.js'

function setup(t, plugins, options = {}) {
  const runtime = createRuntime({ ...options, plugins })
  t.after(() => runtime.dispose())
  return runtime
}

test('Inventory mutations are atomic, emit positive deltas and isolate instances', (t) => {
  const plugin = inventory({ initial: { a: 1 } })
  const app = setup(t, [plugin])
  const other = setup(t, [plugin])
  const items = app.get('inventory')
  const log = []
  app.events.onAny((name, data) => log.push([name, data]))
  assert.equal(items.add('a', 2), 3)
  assert.equal(items.has('a', 3), true)
  assert.equal(items.remove('a', 4), false)
  assert.equal(items.count('a'), 3)
  assert.equal(items.remove('a', 3), true)
  assert.equal(items.has('a'), false)
  assert.deepEqual(items.read(), {})
  assert.deepEqual(log, [
    ['item:added', { itemId: 'a', quantity: 2, total: 3 }],
    ['item:removed', { itemId: 'a', quantity: 3, total: 0 }],
  ])
  assert.deepEqual(other.get('inventory').read(), { a: 1 })
  items.add('__proto__')
  const copy = items.read()
  copy.__proto__ = 0
  assert.equal(items.count('__proto__'), 1)
  assert.throws(() => items.add('a', 0), RangeError)
  assert.throws(() => items.remove('a', -1), RangeError)
  assert.throws(() => items.has('a', 1.5), RangeError)
  items.add('a', Number.MAX_SAFE_INTEGER)
  assert.throws(() => items.add('a'), RangeError)
  assert.equal(items.count('a'), Number.MAX_SAFE_INTEGER)
})

test('Actors keep stable read snapshots and validate additions and updates', (t) => {
  const app = setup(t, [actors()])
  const table = app.get('actors')
  const stats = { a: -1 }
  const entry = table.add({ id: 'a', maxHp: 5, stats })
  stats.a = 0
  assert.equal(entry.stats.a, -1)
  assert.throws(() => {
    entry.stats.a = 1
  }, TypeError)
  assert.throws(() => table.add({ id: 'a' }), /Duplicate/)
  assert.throws(() => table.update('a', { hp: 7 }), RangeError)
  assert.throws(() => table.update('a', { stats: { a: NaN } }), /stat/)
  assert.throws(() => table.update('a', { id: 'b' }), /id/)
  assert.throws(() => table.add({ id: 'b', typo: 4 }), /field/)
  assert.equal(table.get('a'), entry)
  const updated = table.update('a', { team: 'b', hp: 3 })
  assert.equal(entry.hp, 5)
  assert.deepEqual(updated, { id: 'a', maxHp: 5, hp: 3, team: 'b', stats: { a: -1 } })
  assert.equal(table.remove('a'), true)
  assert.equal(table.get('a'), null)
  assert.deepEqual(table.list(), [])
})

test('Combat clamps changes and reports a single transition to zero', (t) => {
  assert.throws(() => createRuntime({ plugins: [combat()] }), /Missing plugin/)
  const app = setup(t, [combat(), actors({ initial: [{ id: 'a', hp: 3 }] })])
  const api = app.get('combat')
  const log = []
  app.events.onAny((name, data) => log.push([name, data]))
  assert.throws(() => api.damage('b', 1), /Unknown target/)
  assert.throws(() => api.damage('a', -1), RangeError)
  assert.equal(api.heal('a', 1), 0)
  assert.equal(api.damage('a', 7), 3)
  assert.equal(api.damage('a', 7), 0)
  assert.equal(api.heal('a', 5), 3)
  const event = { targetId: 'a', sourceId: null, amount: 3, hp: 0 }
  assert.deepEqual(log, [
    ['combat:damage', event],
    ['combat:defeated', event],
    ['combat:heal', { ...event, hp: 3 }],
  ])
})

test('Cooldown is per source and action, applies before listeners and follows saved simulation time', (t) => {
  const app = setup(
    t,
    [
      actors({
        initial: [
          { id: 'a', hp: 5 },
          { id: 'b', hp: 5 },
        ],
      }),
      combat({ cooldown: 0.07 }),
    ],
    { hz: 100, maxSteps: 20 },
  )
  const api = app.get('combat')
  const source = { sourceId: 's' }
  let nested
  app.events.once('combat:damage', () => {
    nested = api.damage('b', 1, source)
  })
  app.start()
  assert.equal(api.damage('a', 1, source), 1)
  assert.equal(nested, 0)
  assert.equal(api.heal('a', 1, source), 1)
  assert.equal(api.damage('a', 1, { sourceId: 'r' }), 1)
  app.advance(0.06)
  const saved = app.snapshot()
  app.pause()
  app.advance(3)
  app.resume()
  assert.equal(api.damage('b', 1, source), 0)
  app.advance(0.01)
  assert.equal(api.damage('b', 1, source), 1)
  const after = app.snapshot()
  app.restore(saved)
  assert.equal(api.damage('b', 1, source), 0)
  app.advance(0.01)
  assert.equal(api.damage('b', 1, source), 1)
  assert.deepEqual(app.snapshot(), after)
})

test('Interaction uses XZ distance, per-entry range, enabled flag and insertion order', (t) => {
  const app = setup(t, [
    interactions({
      radius: 5,
      initial: [
        { id: 'a', kind: 'item', x: 3, z: 4 },
        { id: 'b', x: -5, z: 0 },
      ],
    }),
  ])
  const api = app.get('interactions')
  const origin = { x: 0, z: 0 }
  const log = []
  app.events.on('entity:interact', (data) => log.push(data))
  api.add({ id: 'c', x: 1, z: 0, radius: 0 })
  assert.equal(api.nearest(origin).id, 'a')
  assert.equal(api.interact({ x: 0, z: -10 }), null)
  assert.deepEqual(log, [])
  assert.equal(api.interact(origin).id, 'a')
  assert.deepEqual(log, [{ kind: 'item', id: 'a' }])
  api.update('a', { enabled: false })
  assert.equal(api.nearest(origin).id, 'b')
  api.update('c', { x: 0 })
  assert.equal(api.nearest(origin).id, 'c')
  assert.throws(() => api.nearest({ x: 0 }), RangeError)
  assert.throws(() => api.update('c', { radius: -1 }), RangeError)
  assert.equal(api.remove('c'), true)
  assert.equal(api.nearest(origin).id, 'b')
})

test('JSON saves restore all modules silently and invalid states roll back together', (t) => {
  const app = setup(t, [inventory(), actors(), interactions(), combat({ cooldown: 1 })])
  const empty = app.snapshot()
  app.get('inventory').add('a')
  app.get('actors').add({ id: 'a', hp: 3 })
  app.get('interactions').add({ id: 'b', x: 0, z: 0 })
  app.get('combat').damage('a', 1)
  const saved = JSON.parse(JSON.stringify(app.snapshot()))
  const events = []
  app.events.onAny((name) => events.push(name))
  app.restore(empty)
  assert.deepEqual(app.snapshot(), empty)
  for (const [id, value] of Object.entries({
    inventory: { a: -1 },
    actors: [{ id: 'a' }],
    interactions: [...saved.state.interactions, ...saved.state.interactions],
    combat: [['damage:a', -1]],
  })) {
    const invalid = structuredClone(saved)
    invalid.state[id] = value
    assert.throws(() => app.restore(invalid))
    assert.deepEqual(app.snapshot(), empty)
  }
  app.restore(saved)
  assert.deepEqual(app.snapshot(), saved)
  assert.deepEqual(events, ['runtime:restored', 'runtime:restored'])
})
