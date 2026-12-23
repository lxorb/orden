import { portOf } from './ports'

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
export interface PartPorts {
  'shell.part': <T>(load: () => Promise<T>, asked: boolean) => Promise<T>
}
function part<T>(load: () => Promise<T>, asked: boolean): Promise<T> {
  const fetching = portOf('shell.part')
  return fetching.ok ? fetching.value(load, asked) : load()
}
export const untilLoaded = <T>(load: () => Promise<T>): Promise<T> => part(load, false)
export const pressLoaded = <T>(load: () => Promise<T>): Promise<T> => part(load, true)
export function whenLoaded<T>(load: () => Promise<T>, use: (loaded: T) => void): () => void {
  let wanted = true
  void untilLoaded(load).then((loaded) => {
    if (wanted) use(loaded)
  })
  return () => {
    wanted = false
  }
}
