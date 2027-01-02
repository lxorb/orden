import { tick } from 'svelte'
import { unawaited } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import { CodeLate } from '../../platform/src/api'
import { holdKeys, typeAhead } from './caret'
import { overlays } from './overlays'
import { reloading } from './reloading.svelte'
import { handKeys } from './tab-through'

const anotherTry = (error: unknown) => !(error instanceof CodeLate)
function watched<T>(load: () => Promise<T>, missed: () => void): { fetch: () => Promise<T>; key: object } {
  const key = {}
  let tries = 0
  let last: Promise<T> | null = null
  const ask = door(() => {
    tries++
    const loading = reloading.wanted(load, key)
    loading.catch((error: unknown) => reloading.knows(error))
    return loading
  }, anotherTry)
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
  ask: (withdrawn?: () => void) => Promise<T>
  warm: () => Promise<T>
  readonly asked: Promise<T> | null
}
function untilShown(withdraw: () => void, typed: boolean): () => void {
  let escaped = false
  const release = typed ? holdKeys() : () => undefined
  const close = () => {
    escaped = true
    release()
    withdraw()
  }
  const uncover = overlays.show(close, undefined, null)
  return () => {
    uncover()
    release()
    if (!escaped) {
      unawaited(typeAhead())
      return
    }
    const { depth } = overlays
    const at = document.activeElement
    void tick().then(() => {
      if (overlays.depth <= depth) return
      overlays.escape()
      if (at instanceof HTMLElement) handKeys(at)
    })
  }
}
export const keyboardDoors: Latched<unknown>[] = []
export function latched<T>(
  load: () => Promise<{ default: T }>,
  quiet = false,
  takesKeyboard = !quiet,
  typed = takesKeyboard,
): Latched<T> {
  let wanted = false
  let here = false
  let shown = (): void => undefined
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
  const ask = (quietly = quiet, withdrawn?: () => void) => {
    const fetching = fetch()
    if (fetching !== asking) {
      asking = fetching
      wanted = false
      answer = new Promise((resolve) => (arrive = resolve))
      fetching.then(
        (one) => {
          here = true
          arrive(one)
          shown()
        },
        () => shown(),
      )
      asked = answer
    }
    if (!quietly && !wanted) {
      wanted = true
      const withdraw = () => {
        wanted = false
        withdrawn?.()
      }
      if (takesKeyboard && !here) shown = untilShown(withdraw, typed)
    }
    return answer
  }
  const latch: Latched<T> = {
    ask: (withdrawn) => ask(quiet, withdrawn),
    warm: () => {
      unawaited(ask(true))
      return fetch()
    },
    get asked() {
      return asked
    },
  }
  if (takesKeyboard) keyboardDoors.push(latch)
  return latch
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
