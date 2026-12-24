export function memoryStorage(store = new Map<string, string>(), room = Infinity): Storage {
  const methods: Storage = {
    get length() {
      return store.size
    },
    key: (index) => [...store.keys()][index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > room) throw new DOMException('full', 'QuotaExceededError')
      store.set(key, value)
    },
    removeItem: (key) => void store.delete(key),
    clear: () => store.clear(),
  }
  return new Proxy(Object.create(methods) as Storage, {
    get: (one, key) => store.get(String(key)) ?? (Reflect.get(one, key) as unknown),
    ownKeys: () => [...store.keys()],
    getOwnPropertyDescriptor: (_, key) => {
      const value = store.get(String(key))
      return value === undefined ? undefined : { value, writable: true, enumerable: true, configurable: true }
    },
  })
}
