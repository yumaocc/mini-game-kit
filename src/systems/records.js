export function identifier(value) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Expected a nonempty id')
  return value
}

export function record(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(value))
  ) {
    throw new TypeError('Expected a plain object')
  }
  return value
}

// Records are immutable. Replacing one keeps any previously returned read valid.
export function records(initial, normalize) {
  let entries = new Map()

  function validate(value, saved = false) {
    const result = normalize(record(value))
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(result, key)) throw new Error('Unknown field: ' + key)
    }
    if (saved && Object.keys(value).length !== Object.keys(result).length) {
      throw new Error('Incomplete saved record: ' + result.id)
    }
    return Object.freeze(result)
  }
  function insert(target, entry) {
    if (target.has(entry.id)) throw new Error('Duplicate id: ' + entry.id)
    target.set(entry.id, entry)
    return entry
  }
  function load(values, saved) {
    if (!Array.isArray(values)) throw new TypeError('Expected a record array')
    const next = new Map()
    for (const value of values) insert(next, validate(value, saved))
    entries = next
  }
  load(initial, false)

  const api = {
    add: (value) => insert(entries, validate(value)),
    get: (id) => entries.get(identifier(id)) ?? null,
    [Symbol.iterator]: () => entries.values(),
    list: () => [...entries.values()],
    remove: (id) => entries.delete(identifier(id)),
    update(id, patch) {
      const current = api.get(id)
      if (!current) throw new Error('Unknown id: ' + id)
      if (Object.hasOwn(record(patch), 'id')) throw new Error('Cannot change id')
      const next = validate({ ...current, ...patch })
      entries.set(id, next)
      return next
    },
  }
  return { api, snapshot: api.list, restore: (data) => load(data, true) }
}
