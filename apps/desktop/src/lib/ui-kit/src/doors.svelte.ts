import { tick, untrack } from 'svelte'
import { pressLoaded, unawaited } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import { imeTook, mayBeCommand } from './keys'
import { type TextField, textFieldOf } from './menu.svelte'
import { overlays } from './overlays'
import { reloading } from './reloading.svelte'
import { viewport } from './viewport.svelte'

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
  ask: () => Promise<T>
  warm: () => Promise<T>
  readonly asked: Promise<T> | null
}
type Land = (show: () => void, withdrawn?: boolean) => unknown
export const atOnce: Land = (show) => {
  show()
}
let release = (): void => undefined
export function holdKeyboard(): Land {
  if (typeof document === 'undefined' || (viewport.touch && !viewport.typing)) return atOnce
  release()
  const from = document.activeElement
  const selection = getSelection()
  const picked = selection?.rangeCount && !textFieldOf(from) ? selection.getRangeAt(0) : null
  const field = document.createElement('input')
  field.className = 'orden-said'
  document.body.prepend(field)
  let escaped = false
  const leave = () => {
    const held = document.activeElement === field
    field.remove()
    if (!held) return
    if (picked) {
      selection?.removeAllRanges()
      selection?.addRange(picked)
    }
    focus(from)
  }
  const uncover = overlays.show(
    () => {
      escaped = true
      leave()
    },
    undefined,
    null,
  )
  const keys: KeyboardEvent[] = []
  field.addEventListener('keydown', (event) => {
    if (!mayBeCommand(event) && !imeTook(event)) keys.push(event)
  })
  focus(field)
  release = leave
  return async (show, withdrawn) => {
    release()
    leave()
    const said = field.value
    const pressed = keys.splice(0)
    field.value = ''
    if (escaped && withdrawn) return
    const before = document.activeElement
    show()
    await tick()
    uncover()
    const at = document.activeElement
    if (at === before) return
    if (!escaped) {
      const to = textFieldOf(at)
      if (to) typeInto(to, said)
      else for (const key of pressed) document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', key))
      return
    }
    at?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    focus(before)
  }
}
export function surfaceLoaded<T>(load: () => Promise<T>): Promise<T> {
  const land = untrack(holdKeyboard)
  const lost = (error: unknown) => {
    land(() => undefined)
    throw error
  }
  return new Promise((resolve, reject) => {
    pressLoaded(() => load().catch(lost)).then((one) => land(() => resolve(one), true), reject)
  })
}
function focus(at: Element | null): void {
  if (at instanceof HTMLElement) at.focus({ preventScroll: true })
}
function typeInto(field: TextField | null, text: string): void {
  if (!field || !text) return
  if (field.selectionStart === null) field.value += text
  else field.setRangeText(text, field.selectionStart, field.selectionEnd ?? field.selectionStart, 'end')
  field.dispatchEvent(new Event('input', { bubbles: true }))
}
export const keyboardDoors: Latched<unknown>[] = []
export function latched<T>(load: () => Promise<{ default: T }>, quiet = false, takesKeyboard = !quiet): Latched<T> {
  let wanted = false
  let here = false
  let land = atOnce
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
      fetching.then(
        (one) => {
          here = true
          land(() => arrive(one))
        },
        () => land(() => undefined),
      )
      asked = answer
    }
    if (!quietly && !wanted) {
      wanted = true
      if (takesKeyboard && !here) land = untrack(holdKeyboard)
    }
    return answer
  }
  const latch: Latched<T> = {
    ask: () => ask(),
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
