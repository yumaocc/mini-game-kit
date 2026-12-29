export function invalid(path, reason) {
  throw new TypeError(path + ': ' + reason)
}

// Read only JSON values. In particular, never call getters or toJSON supplied by external data.
export function checkJSON(value, path, ancestors = new Set()) {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    Number.isFinite(value)
  )
    return
  const array = Array.isArray(value)
  if (typeof value !== 'object') invalid(path, 'Expected a JSON value')
  const prototype = Object.getPrototypeOf(value)
  if (array ? prototype !== Array.prototype : prototype !== null && prototype !== Object.prototype) {
    invalid(path, 'Expected a JSON value')
  }
  if (ancestors.has(value)) invalid(path, 'Circular reference')
  ancestors.add(value)
  let count = 0
  for (const key of Reflect.ownKeys(value)) {
    if (array && key === 'length') continue
    const field = array ? path + '[' + String(key) + ']' : path + '.' + String(key)
    const property = Object.getOwnPropertyDescriptor(value, key)
    if (typeof key !== 'string' || !property.enumerable || !('value' in property))
      invalid(field, 'Expected a JSON field')
    if (array && key !== String(count++)) invalid(field, 'Expected a dense JSON array')
    checkJSON(property.value, field, ancestors)
  }
  if (array && count !== value.length) invalid(path + '[' + count + ']', 'Missing array entry')
  ancestors.delete(value)
}

export function copyData(value) {
  checkJSON(value, '$')
  return JSON.parse(JSON.stringify(value))
}
