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
export type When = 'ahead' | 'pressed' | 'typed'
export interface Once<T> {
  (): Promise<T>
  readonly here: boolean
  readonly typed: boolean
}
const ahead = new Set<Once<unknown>>()
export const fetchedAhead: Iterable<Once<unknown>> = ahead
/* @__NO_SIDE_EFFECTS__ */
export function onceLoaded<T>(load: () => Promise<T>, when: When = 'ahead'): Once<T> {
  let got: Promise<T> | null = null
  const came = (one: T): T => {
    once.here = true
    return one
  }
  const lost = (error: unknown): never => {
    got = null
    throw error
  }
  const once = Object.assign((): Promise<T> => (got ??= load().then(came, lost)), {
    here: false,
    typed: when === 'typed',
  })
  if (when !== 'pressed') ahead.add(once)
  return once
}
type Load<T> = (() => Promise<T>) & Partial<Once<T>>
export interface PartPorts {
  'shell.part': <T>(load: Load<T>, asked: boolean) => Promise<T>
}
function part<T>(load: Load<T>, asked: boolean): Promise<T> {
  const fetching = portOf('shell.part')
  return fetching.ok ? fetching.value(load, asked) : load()
}
export const arrived = <T>(load: () => Promise<T>): Promise<T> => part(load, false)
export const pressLoaded = <T>(load: Once<T>): Promise<T> => part(load, true)
let first: Promise<void> | null = null
export function loadsAfter(shown: Promise<void>): void {
  first = shown.then(() => {
    first = null
  })
}
export function whenLoaded<T>(load: Load<T>, use: (loaded: T) => void): () => void {
  let wanted = true
  const fetch = () =>
    wanted
      ? load().then((loaded) => {
          if (wanted) use(loaded)
        })
      : undefined
  void (first && !load.here ? first.then(fetch) : fetch())
  return () => {
    wanted = false
  }
}
