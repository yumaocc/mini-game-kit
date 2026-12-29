import { createConditionRegistry, createEffectRegistry } from '@overworld-engine/core'
import { createQuestEngine } from '@overworld-engine/quest'
import { copyData } from '../core/data.js'

function idsOf(list, field) {
  if (!Array.isArray(list)) throw new TypeError(field + ' must be an array')
  const ids = new Set()
  for (const x of list) {
    if (typeof x?.id !== 'string' || !x.id || x.id in Object.prototype || ids.has(x.id))
      throw new Error('Invalid or duplicate ' + field + ' id: ' + x?.id)
    ids.add(x.id)
  }
  return ids
}
function validateDefinitions(list, effects, conditions) {
  const ids = idsOf(list, 'quest')
  for (const q of list) {
    idsOf(q.objectives, 'objective')
    if (!q.objectives.length) throw new Error('Quest has no objectives: ' + q.id)
    for (const o of q.objectives) {
      if (!Number.isFinite(o.target) || o.target <= 0)
        throw new RangeError('Invalid objective target: ' + o.id)
      if (o.trigger && (typeof o.trigger.event !== 'string' || !o.trigger.event))
        throw new Error('Missing trigger event: ' + o.id)
    }
    for (const ref of [...(q.chainNext ?? []), ...(q.prerequisites?.quests ?? [])])
      if (!ids.has(ref) || ref === q.id) throw new Error('Invalid quest reference: ' + ref)
    for (const r of q.rewards ?? [])
      if (typeof effects.get(r.type) !== 'function') throw new Error('Unknown reward: ' + r.type)
    for (const c of q.prerequisites?.conditions ?? [])
      if (typeof conditions.get(c.type) !== 'function') throw new Error('Unknown condition: ' + c.type)
  }
}
function checkProgress({ active, completed }, definitions) {
  const check = (id) => Object.hasOwn(definitions, id)
  if (
    !active ||
    typeof active !== 'object' ||
    Array.isArray(active) ||
    !Array.isArray(completed) ||
    completed.some((id) => typeof id !== 'string' || !check(id)) ||
    new Set(completed).size !== completed.length
  )
    throw new Error('Invalid completed quests')
  for (const [id, q] of Object.entries(active)) {
    if (!check(id) || completed.includes(id) || q.questId !== id || !Number.isFinite(q.startedAt))
      throw new Error('Invalid active quest: ' + id)
    const objectives = definitions[id].objectives
    if (
      !q.objectives ||
      Array.isArray(q.objectives) ||
      Object.keys(q.objectives).length !== objectives.length
    )
      throw new Error('Objective count mismatch')
    for (const o of objectives) {
      const p = q.objectives[o.id]
      if (
        !Number.isFinite(p?.current) ||
        p.current < 0 ||
        p.current > o.target ||
        p.completed !== (p.current === o.target)
      )
        throw new Error('Invalid objective progress: ' + o.id)
    }
    if (objectives.every((o) => q.objectives[o.id].completed))
      throw new Error('Finished quest still marked active: ' + id)
  }
}

// Definitions are plain data. Only explicitly registered functions are executed.
export function quests({ definitions = [], effects = {}, conditions = {}, requires = [] } = {}) {
  return {
    id: 'quests',
    requires,
    setup(ctx) {
      const rewards = createEffectRegistry().registerAll(effects)
      const tests = createConditionRegistry().registerAll(conditions)
      const list = copyData(definitions)
      validateDefinitions(list, rewards, tests)
      const engine = createQuestEngine({
        quests: list,
        events: ctx.events,
        clock: () => Math.round(ctx.time * 1000),
        context: () => ctx,
        conditions: tests,
        effects: rewards,
      })
      const read = () => {
        const { active, completed } = engine.getState()
        return copyData({ active, completed })
      }
      return {
        api: {
          start: (id) =>
            typeof id === 'string' &&
            Object.hasOwn(engine.getState().definitions, id) &&
            engine.startQuest(id),
          advance(id, objective, amount = 1) {
            if (!Number.isFinite(amount)) throw new TypeError('Invalid progress amount')
            if (typeof id === 'string' && Object.hasOwn(engine.getState().active, id))
              engine.reportProgress(id, objective, amount)
          },
          active: (id) => typeof id === 'string' && Object.hasOwn(engine.getState().active, id),
          completed: engine.isCompleted,
          read,
        },
        snapshot: read,
        restore(value) {
          checkProgress(value, engine.getState().definitions)
          engine.store.setState(copyData({ active: value.active, completed: value.completed }))
          engine.resubscribe()
        },
        dispose: engine.dispose,
      }
    },
  }
}

// Data-only event rules, independent of quests. A synchronous cycle cannot re-enter a running rule.
export function triggers({ definitions = [], effects = {}, conditions = {}, requires = [] } = {}) {
  return {
    id: 'triggers',
    requires,
    setup(ctx) {
      const actions = createEffectRegistry().registerAll(effects)
      const checks = createConditionRegistry().registerAll(conditions)
      const list = copyData(definitions)
      idsOf(list, 'trigger')
      const singles = new Set(),
        running = new Set()
      let fired = new Set()
      for (const rule of list) {
        if (
          typeof rule.event !== 'string' ||
          !rule.event.trim() ||
          (rule.once !== undefined && typeof rule.once !== 'boolean') ||
          !Array.isArray(rule.effects) ||
          !rule.effects.length ||
          (rule.conditions !== undefined && !Array.isArray(rule.conditions))
        )
          throw new Error('Invalid rule: ' + rule.id)
        if (rule.once) singles.add(rule.id)
        for (const ref of rule.effects)
          if (typeof actions.get(ref.type) !== 'function') throw new Error('Unknown effect: ' + ref.type)
        for (const ref of rule.conditions ?? [])
          if (typeof checks.get(ref.type) !== 'function')
            throw new Error('Unknown condition: ' + ref.type)
        ctx.on(rule.event, (payload) => {
          if (fired.has(rule.id) || running.has(rule.id)) return
          running.add(rule.id)
          try {
            for (const ref of rule.conditions ?? []) {
              const result = checks.get(ref.type)(copyData(ref.params ?? {}), ctx, payload)
              if (typeof result !== 'boolean')
                throw new TypeError('Condition must return a boolean: ' + ref.type)
              if (!result) return
            }
            if (rule.once) fired.add(rule.id)
            for (const ref of rule.effects)
              actions.get(ref.type)(copyData(ref.params ?? {}), ctx, payload)
          } catch (error) {
            ctx.events.emit('trigger:error', { id: rule.id, error })
          } finally {
            running.delete(rule.id)
          }
        })
      }
      return {
        api: { fired: (id) => fired.has(id) },
        snapshot: () => [...fired],
        restore(ids) {
          if (
            !Array.isArray(ids) ||
            new Set(ids).size !== ids.length ||
            ids.some((id) => !singles.has(id))
          )
            throw new Error('Invalid trigger history')
          fired = new Set(ids)
        },
      }
    },
  }
}
