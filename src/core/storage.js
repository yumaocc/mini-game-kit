export function memoryStorage() {
  const entries = new Map()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  }
}
export function createSaves(runtime, { storage = memoryStorage(), namespace = 'mini' } = {}) {
  const key = (slot) => [namespace, runtime.id, slot].map(encodeURIComponent).join(':')
  return {
    save(slot = 'default') {
      const data = runtime.snapshot()
      storage.setItem(key(slot), JSON.stringify(data))
      return data
    },
    load(slot = 'default') {
      const raw = storage.getItem(key(slot))
      if (raw == null) return false
      runtime.restore(JSON.parse(raw))
      return true
    },
    remove(slot = 'default') {
      storage.removeItem(key(slot))
    },
  }
}
