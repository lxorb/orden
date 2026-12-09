import { door } from '@orden/markdown/door'
import { reloading } from './reloading.svelte'

function watched<T>(load: () => Promise<T>, missed: () => void): { fetch: () => Promise<T>; key: object } {
  const key = {}
  let tries = 0
  let last: Promise<T> | null = null
  const ask = door(() => {
    tries++
    const loading = load()
    loading.catch((error: unknown) => reloading.knows(error))
    return loading
  })
  const fetch = () => {
    const fetching = ask()
    if (fetching !== last) {
      last = fetching
      fetching.then(() => {
        if (tries > 1) reloading.arrived(key)
      }, missed)
    }
    return fetching
  }
  return { fetch, key }
}
export function retried<T>(load: () => Promise<T>): () => Promise<T> {
  const { fetch, key } = watched(load, () => reloading.missing(key, () => (ask = () => fetch())))
  let ask = $state.raw(fetch)
  return () => ask()
}
export function held<T>(load: () => Promise<{ default: T }>): () => Promise<T> {
  return retried(() => load().then((one) => one.default))
}
const never = new Promise<never>(() => undefined)
export const quietly = <T>(asked: Promise<T>): Promise<T> => asked.catch(() => never)
export interface Latched<T> {
  ask: (quietly?: boolean) => Promise<T>
  readonly asked: Promise<T> | null
}
export function latched<T>(load: () => Promise<{ default: T }>, quiet = false): Latched<T> {
  let wanted = false
  let asking: Promise<T> | null = null
  let answer: Promise<T> = never
  let asked = $state<Promise<T> | null>(null)
  let arrive: (one: T) => void = () => undefined
  const { fetch, key } = watched(
    () => load().then((one) => one.default),
    () => {
      const waiting = arrive
      asking = null
      asked = null
      if (wanted) reloading.missing(key, () => void ask().then(waiting), true)
    },
  )
  const ask = (quietly = quiet) => {
    const fetching = fetch()
    if (fetching !== asking) {
      asking = fetching
      wanted = false
      answer = new Promise((resolve) => (arrive = resolve))
      fetching.then(arrive, () => undefined)
      asked = answer
    }
    wanted ||= !quietly
    return answer
  }
  return {
    ask,
    get asked() {
      return asked
    },
  }
}
interface Readied<T> {
  ask: () => Promise<T | null>
  readonly one: T | null
}
export function readied<T>(load: () => Promise<{ default: T }>): Readied<T> {
  const fetch = held(load)
  let one = $state.raw<T | null>(null)
  return {
    ask: () =>
      fetch().then(
        (got) => (one = got),
        () => one,
      ),
    get one() {
      return one
    },
  }
}
