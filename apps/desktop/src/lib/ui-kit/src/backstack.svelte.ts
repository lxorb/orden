import { providePort, type Source, type Unlocked, whenPortProvided } from '@orden/contracts'
import { flushSync, untrack } from 'svelte'
import { answer, heldWhileShown, isMobile, log } from '../../platform/src/api'
import { type Holds, nextPlace, nowhere, type Opener, overlays, placed } from './overlays'
import { leaveField } from './portal'
import { handKeys } from './tab-through'
import { viewport } from './viewport.svelte'

interface Layer {
  close: () => void
  place: number
}
interface Entries {
  currentEntry: { index: number } | null
  entries: () => { key: string }[]
  traverseTo: (key: string) => { finished: Promise<unknown> }
}
function depthOf(state: unknown): number {
  const depth = (state as { ordenDepth?: unknown } | null)?.ordenDepth
  return typeof depth === 'number' && depth > 0 ? depth : 0
}
class BackStack {
  private layers: Layer[] = []
  private listening = false
  private at = 0
  private moving = false
  private queued = false
  open(close: () => void, place: number): () => void {
    this.listen()
    const layer = { close, place }
    placed(this.layers, layer)
    this.grow()
    return () => {
      const index = this.layers.indexOf(layer)
      if (index < 0) return
      this.layers.splice(index, 1)
      this.later()
    }
  }
  private grow() {
    while (!isMobile && !this.moving && this.at < this.layers.length) history.pushState({ ordenDepth: ++this.at }, '')
  }
  private later() {
    if (this.queued) return
    this.queued = true
    queueMicrotask(() => {
      this.queued = false
      this.settle()
    })
  }
  private settle() {
    this.grow()
    const spare = this.at - this.layers.length
    const { navigation } = window as { navigation?: Entries }
    const kept = navigation?.entries()[(navigation.currentEntry?.index ?? 0) - spare]
    if (this.moving || spare <= 0 || !navigation || !kept) return
    this.moving = true
    const landed = (then: () => void) => () => {
      this.moving = false
      this.at = depthOf(history.state)
      then()
    }
    navigation.traverseTo(kept.key).finished.then(
      landed(() => this.settle()),
      landed(() => this.grow()),
    )
  }
  back(steps: number): boolean {
    dropLeaving()
    const gone = this.layers.splice(-steps).reverse()
    closeAll(gone.map((one) => one.close))
    return gone.length > 0
  }
  private listen() {
    if (this.listening) return
    this.listening = true
    if (isMobile) {
      answer('__ordenBack', () => this.back(1))
      return
    }
    this.at = depthOf(history.state)
    window.addEventListener('popstate', () => {
      if (this.moving) return
      const left = this.at - depthOf(history.state)
      this.at -= left
      if (left > 0) this.back(left)
      this.settle()
    })
  }
}
const backstack = new BackStack()
export const stepBack = (): unknown => (isMobile ? backstack.back(1) : history.back())
export function closeOnBack(open: boolean, close: () => unknown, under = false): (() => void) | undefined {
  if (!open || !viewport.touch) return
  const place = under ? -nextPlace() : nextPlace()
  return heldWhileOpen(close, (shut) => backstack.open(shut, place))
}
interface Mounted {
  heard: number
  off: (() => void) | null
}
let mounted: Mounted[] = []
let asked = $state(0)
const dropLeaving = () =>
  untrack(() => {
    if (!mounted.length) return
    asked += 1
    flushSync()
    for (const one of mounted) {
      if (one.heard === asked) continue
      one.off?.()
      one.off = null
    }
  })
overlays.dropLeaving = dropLeaving
function heldWhileOpen(close: () => unknown, put: (shut: () => void) => () => void): () => void {
  const inEffect = $effect.tracking()
  return heldWhileShown(() => {
    const one: Mounted = { heard: untrack(() => asked), off: null }
    const again = () => {
      one.off = null
      untrack(() => (asked += 1))
    }
    const shut = () => {
      one.off?.()
      one.off = () => undefined
      let going: unknown
      try {
        going = close()
      } finally {
        if (!(going instanceof Promise)) again()
      }
      if (going instanceof Promise) void going.finally(again)
    }
    one.off = put(shut)
    if (!inEffect) return () => one.off?.()
    $effect(() => {
      one.heard = asked
      untrack(() => (one.off ??= put(shut)))
    })
    mounted.push(one)
    return () => {
      mounted = mounted.filter((other) => other !== one)
      one.off?.()
    }
  })
}
type Rest = [holds?: Holds | undefined, from?: Opener | null | undefined, keepsFocus?: boolean]
interface Drawn {
  readonly source: Source
  readonly drawn: () => readonly (HTMLElement | null | undefined)[]
}
let note = $state.raw<(path: string) => 'none' | 'open' | 'shut'>(() => 'shut')
let pass = $state.raw<() => boolean>(() => false)
whenPortProvided('lock.note', (asked) => (note = asked))
whenPortProvided('lock.pass', (asked) => (pass = asked))
let question = $state.raw<Source>('app')
export function asking(source: Source): void {
  question = source
}
const pathOf = (source: Exclude<Source, string>) => ('note' in source ? source.note.path : source.path)
export function readable(source: Source): boolean {
  if (source === 'asks') return readable(question)
  if (typeof source === 'string') return source !== 'pass' || pass()
  const path = pathOf(source)
  return path === null || note(path) !== 'shut'
}
export function opened(source: Source): boolean {
  if (typeof source === 'string') return readable(source)
  const path = pathOf(source)
  return path !== null && note(path) === 'open'
}
const nameOf = (source: Source) => (typeof source === 'string' ? source : 'note' in source ? source.note : source.path)
const hidden = new WeakMap<HTMLElement, { of: unknown; at: HTMLElement | null }>()
function hide(node: HTMLElement, source: Source): void {
  if (hidden.has(node)) return
  const at = document.activeElement
  hidden.set(node, { of: nameOf(source), at: at instanceof HTMLElement && node.contains(at) ? at : null })
  leaveField(node)
  node.inert = true
  node.style.setProperty('display', 'none', 'important')
  for (const media of node.querySelectorAll<HTMLMediaElement>('video, audio')) media.pause()
}
function show(node: HTMLElement): void {
  const was = hidden.get(node)
  if (!was) return
  hidden.delete(node)
  node.inert = false
  node.style.removeProperty('display')
  if (was.at && nowhere()) handKeys(was.at)
}
function veil({ source, drawn }: Drawn, open: boolean, close: () => void): void {
  const nodes = drawn().filter((one) => !!one)
  const may = readable(source)
  const gone = may && !opened(source) && nodes.some((one) => hidden.get(one)?.of === nameOf(source))
  if (!may) for (const one of nodes) hide(one, source)
  else if (gone && open) untrack(close)
  else if (!gone && open) for (const one of nodes) show(one)
}
let held: readonly (() => void)[] = []
function veiled(of: Drawn, open: boolean, close: () => void): void {
  $effect(() => veil(of, open, close))
  if (!open) return
  $effect(() => {
    held = [...held, close]
    const left = stands(of.source, close)
    return () => {
      held = held.filter((one) => one !== close)
      left()
    }
  })
}
function closeAll(closes: readonly (() => void)[]): void {
  for (const close of closes)
    try {
      close()
    } catch (error) {
      log('error', `a layer did not close: ${String(error)}`)
    }
}
export const closeHeld = (): void => closeAll(held)
interface Standing {
  readonly source: Source
  over: Standing | undefined
  readonly close: () => void
}
let standing: readonly Standing[] = []
let freed = $state.raw<readonly Standing[]>([])
export function stands(source: Source, close: () => void): () => void {
  if (source === 'asks') return () => undefined
  const one: Standing = { source, over: standing.at(-1), close }
  standing = [...standing, one]
  return () => {
    standing = standing.filter((other) => other !== one)
    const above = standing.filter((other) => other.over === one)
    for (const other of above) other.over = one.over
    if (above.length) freed = [...untrack(() => freed), ...above]
  }
}
$effect.root(() => {
  $effect(() => {
    const now = freed
    if (!now.length) return
    freed = []
    untrack(() =>
      closeAll(now.filter((one) => standing.includes(one) && !readable(one.source)).map((one) => one.close)),
    )
  })
})
providePort('shell.card', (source, close) =>
  $effect.root(() => {
    $effect(() => {
      if (!readable(source)) untrack(close)
    })
  }),
)
export function layer(of: Unlocked, open: true, close: () => void, ...rest: Rest): () => void
export function layer(of: Unlocked | Drawn, open: boolean, close: () => void, ...rest: Rest): (() => void) | undefined
export function layer(
  of: Unlocked | Drawn,
  open: boolean,
  close: () => void,
  ...[holds, from = untrack(() => overlays.opener()), keepsFocus]: Rest
): (() => void) | undefined {
  if (typeof of === 'object') veiled(of, open, close)
  if (!open) return
  const place = nextPlace()
  const held = () =>
    heldWhileOpen(close, (shut) => {
      const uncover = overlays.show(shut, holds, from, keepsFocus, place)
      const stay = viewport.touch ? backstack.open(shut, place) : undefined
      return () => {
        uncover()
        stay?.()
      }
    })
  if (typeof of === 'string') {
    const [uncover, left] = [held(), stands(of, close)]
    return () => {
      uncover()
      left()
    }
  }
  const { source } = of
  const may = $derived(readable(source))
  $effect(() => (may ? held() : undefined))
}
export function cover(_source: Unlocked, open: boolean, close: () => void): (() => void) | undefined {
  return open ? overlays.show(close, undefined, null) : undefined
}
