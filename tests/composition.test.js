import test from 'node:test'
import assert from 'node:assert/strict'
import { createRuntime } from '../src/core/index.js'
import { inventory } from '../src/systems/index.js'
import { triggers, quests } from '../src/adapters/overworld.js'

test('Independent modules communicate through events and restore without replaying effects', () => {
  const plugins = [
    triggers({
      requires: ['inventory'],
      definitions: [
        {
          id: 'r',
          event: 'test:input',
          once: true,
          conditions: [{ type: 'ok' }],
          effects: [{ type: 'add', params: { count: 2 } }],
        },
      ],
      conditions: { ok: (_, ctx, payload) => payload.accepted },
      effects: { add: ({ count }, ctx) => ctx.get('inventory').add('item', count) },
    }),
    quests({
      definitions: [
        {
          id: 'q',
          autoStart: true,
          objectives: [
            { id: 'progress', target: 2, trigger: { event: 'item:added', amountFrom: 'quantity' } },
          ],
        },
      ],
    }),
    inventory(),
  ]
  const a = createRuntime({ plugins }),
    b = createRuntime({ plugins })
  const emit = (app, accepted) => app.events.emit('test:input', { accepted })
  emit(a, false)
  assert.equal(a.get('triggers').fired('r'), false)
  emit(a, true)
  assert.equal(a.get('quests').completed('q'), true)
  assert.equal(b.get('inventory').count('item'), 0)
  b.restore(a.snapshot())
  emit(b, true)
  assert.equal(b.get('inventory').count('item'), 2)
  assert.equal(b.get('quests').completed('q'), true)
  const bad = b.snapshot()
  bad.state.triggers.push('unknown')
  assert.throws(() => b.restore(bad), /Invalid trigger history/)
  assert.deepEqual(b.snapshot(), a.snapshot())
  a.dispose()
  b.dispose()
})
test('Rules require registered operations and cannot recursively invoke themselves', () => {
  const definitions = [{ id: 'loop', event: 'test:nested', effects: [{ type: 'echo' }] }]
  assert.throws(() => createRuntime({ plugins: [triggers({ definitions })] }), /Unknown effect/)
  let count = 0
  const r = createRuntime({
    plugins: [
      triggers({
        definitions,
        effects: {
          echo: (_, ctx) => {
            count++
            ctx.events.emit('test:nested', {})
          },
        },
      }),
    ],
  })
  r.events.emit('test:nested', {})
  assert.equal(count, 1)
  r.dispose()
})
