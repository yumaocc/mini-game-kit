import { checkJSON, invalid } from '../core/data.js'

const idPattern = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/
const sourcePattern = /^[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$/

function object(value, path, keys) {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    invalid(path, 'Expected an object')
  if (!keys) return
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) invalid(path + '.' + key, 'Missing field')
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) invalid(path + '.' + key, 'Unexpected field')
  }
}

function list(value, path) {
  if (!Array.isArray(value)) invalid(path, 'Expected an array')
}

function identifier(value, path, seen) {
  if (typeof value !== 'string' || !idPattern.test(value)) invalid(path, 'Invalid identifier')
  if (seen?.has(value)) invalid(path, 'Duplicate identifier: ' + value)
  seen?.add(value)
}

export function validatePack(pack) {
  checkJSON(pack, '$')
  object(pack, '$', ['schemaVersion', 'id', 'version', 'assets', 'scenes', 'data'])
  if (pack.schemaVersion !== 1) invalid('$.schemaVersion', 'Expected 1')
  identifier(pack.id, '$.id')
  if (!Number.isSafeInteger(pack.version) || pack.version < 1)
    invalid('$.version', 'Expected a positive safe integer')
  object(pack.data, '$.data')
  list(pack.assets, '$.assets')
  list(pack.scenes, '$.scenes')

  const assets = new Set(),
    scenes = new Set()
  pack.assets.forEach((asset, index) => {
    const path = '$.assets[' + index + ']'
    object(asset, path, ['id', 'type', 'src'])
    identifier(asset.id, path + '.id', assets)
    identifier(asset.type, path + '.type')
    if (typeof asset.src !== 'string' || !sourcePattern.test(asset.src))
      invalid(path + '.src', 'Expected a package-relative path')
  })
  pack.scenes.forEach((scene, index) => {
    const path = '$.scenes[' + index + ']'
    object(scene, path, ['id', 'assets', 'data'])
    identifier(scene.id, path + '.id', scenes)
    object(scene.data, path + '.data')
    list(scene.assets, path + '.assets')
    const references = new Set()
    scene.assets.forEach((id, i) => {
      const field = path + '.assets[' + i + ']'
      identifier(id, field, references)
      if (!assets.has(id)) invalid(field, 'Unknown asset: ' + id)
    })
  })
  return pack
}

export function createAssetStore(pack, loaders = {}) {
  const registry = new Map(
    validatePack(pack).assets.map((asset) => [asset.id, Object.freeze({ ...asset })]),
  )
  const cache = new Map()
  let closed = false

  async function acquire(id) {
    if (closed) throw new Error('Asset store disposed')
    const asset = registry.get(id)
    if (!asset) throw new Error('Unknown asset: ' + id)
    let entry = cache.get(id)
    if (!entry) {
      const loader = Object.hasOwn(loaders, asset.type) ? loaders[asset.type] : undefined
      if (typeof loader?.load !== 'function') throw new Error('Missing loader: ' + asset.type)
      if (loader.dispose !== undefined && typeof loader.dispose !== 'function')
        throw new TypeError('Invalid disposer: ' + asset.type)
      entry = { loader, refs: 0, ready: false }
      cache.set(id, entry)
      // Install the shared request before invoking even a synchronous loader.
      entry.request = Promise.resolve()
        .then(() => {
          if (closed) throw new Error('Asset store disposed')
          return loader.load(asset)
        })
        .then((value) => {
          if (closed) {
            loader.dispose?.(value)
            throw new Error('Asset store disposed')
          }
          entry.ready = true
          entry.value = value
          return value
        })
        .catch((error) => {
          cache.delete(id)
          throw error
        })
    }
    entry.refs++
    const value = await entry.request
    if (closed) throw new Error('Asset store disposed')
    return value
  }

  function release(id) {
    const entry = cache.get(id)
    if (!entry?.ready || --entry.refs > 0) return
    cache.delete(id)
    entry.loader.dispose?.(entry.value)
  }

  function dispose() {
    if (closed) return
    closed = true
    const entries = [...cache.values()]
    cache.clear()
    registry.clear()
    const errors = []
    for (const entry of entries) {
      if (!entry.ready) continue
      try {
        entry.loader.dispose?.(entry.value)
      } catch (error) {
        errors.push(error)
      }
    }
    if (errors.length) throw new AggregateError(errors, 'Asset cleanup failed')
  }

  return { acquire, release, dispose }
}
