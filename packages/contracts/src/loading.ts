export function lateParts<Key, Part extends object>() {
  const loads = new Map<Key, () => Promise<Part>>()
  const loaded = new Map<Key, Part>()
  const load = async (key: Key): Promise<Part | undefined> => {
    const one = loads.get(key)
    if (!one || loaded.has(key)) return loaded.get(key)
    const part = await one().catch(() => null)
    if (part && loads.get(key) === one) loaded.set(key, part)
    return loaded.get(key)
  }
  return {
    register: (key: Key, one: () => Promise<Part>): (() => void) => {
      loads.set(key, one)
      loaded.delete(key)
      return () => {
        if (loads.get(key) !== one) return
        loads.delete(key)
        loaded.delete(key)
      }
    },
    keys: () => [...loads.keys()],
    now: (key: Key): Part | undefined => loaded.get(key),
    load,
    loadAll: async (): Promise<void> => {
      await Promise.all([...loads.keys()].map(load))
    },
  }
}
export function whenLoaded<T>(
  load: () => Promise<T>,
  use: (loaded: T) => void,
  missed?: (error: unknown) => void,
): () => void {
  let wanted = true
  const used = load().then((loaded) => {
    if (wanted) use(loaded)
  })
  if (missed)
    void used.catch((error: unknown) => {
      if (wanted) missed(error)
    })
  return () => {
    wanted = false
  }
}
