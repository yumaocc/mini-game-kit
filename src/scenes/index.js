import { createScope } from '../core/runtime.js'
import { createAssetStore, validatePack } from '../content/index.js'
import { copyData } from '../core/data.js'

// Assets are staged asynchronously. Scene setup and the final swap are synchronous.
// A newer request supersedes a slower one. Neither transition stops global systems.
export function scenes({ pack, loaders = {}, factories = {}, requires = [] }) {
  const source = copyData(validatePack(pack))
  return {
    id: 'scenes',
    requires,
    setup(ctx) {
      const store = createAssetStore(source, loaders)
      const definitions = new Map(source.scenes.map((scene) => [scene.id, scene]))
      let current = null,
        pending = null,
        serial = 0,
        closed = false
      function release(scene) {
        // Once a transition is committed, failure of an old disposer does not undo it.
        try {
          scene?.scope.close()
        } catch (error) {
          ctx.events.emit('scene:cleanup-error', { id: scene.id, error })
        }
      }
      async function open(id) {
        if (closed) throw new Error('Scene manager disposed')
        const definition = definitions.get(id)
        if (!definition) throw new Error('Unknown scene: ' + id)
        const factory = Object.hasOwn(factories, id) ? factories[id] : undefined
        if (typeof factory !== 'function') throw new Error('Missing scene factory: ' + id)
        const ticket = ++serial,
          scope = createScope(ctx.events)
        const staged = { scope, id },
          values = new Map()
        const previous = pending
        pending = staged
        release(previous)
        try {
          for (const key of definition.assets) {
            if (ticket !== serial) return false
            const asset = await store.acquire(key)
            if (ticket !== serial) {
              store.release(key)
              return false
            }
            scope.defer(() => store.release(key))
            values.set(key, asset)
          }
          if (ticket !== serial) return false
          pending = null
          const local = Object.create(ctx, {
            data: { value: copyData(definition.data) },
            sceneId: { value: id },
            on: { value: scope.on },
            defer: { value: scope.defer },
            asset: {
              value: (key) => {
                if (!values.has(key)) throw new Error('Asset is not declared by ' + id + ': ' + key)
                return values.get(key)
              },
            },
          })
          const hooks = factory(local)
          if (!hooks || typeof hooks !== 'object' || typeof hooks.then === 'function')
            throw new Error('Expected synchronous scene factory: ' + id)
          staged.hooks = hooks
          if (typeof hooks.dispose === 'function') scope.defer(() => hooks.dispose())
          for (const key of ['tick', 'render', 'dispose']) {
            if (hooks[key] !== undefined && typeof hooks[key] !== 'function')
              throw new TypeError('Invalid scene hook: ' + key)
          }
        } catch (error) {
          if (pending === staged) pending = null
          release(staged)
          if (ticket !== serial) return false
          ctx.events.emit('scene:error', { id, error })
          throw error
        }
        if (ticket !== serial) {
          release(staged)
          return false
        }
        const old = current
        current = staged
        release(old)
        ctx.events.emit('scene:changed', { id, previous: old?.id ?? null })
        return true
      }
      function close() {
        ++serial
        const loading = pending
        pending = null
        const old = current
        current = null
        release(loading)
        release(old)
      }
      return {
        api: {
          open,
          close,
          get current() {
            return current?.id ?? null
          },
        },
        tick: (dt) => current?.hooks.tick?.(dt),
        render: (alpha) => current?.hooks.render?.(alpha),
        dispose() {
          closed = true
          close()
          store.dispose()
        },
      }
    },
  }
}
