import type { Unlocked } from '@orden/contracts'
import { flushSync, untrack } from 'svelte'
import { heldWhileShown } from '../../platform/src/api'
import { type Holds, nextPlace, type Opener, overlays, placed } from './overlays'
import { type Drawn, readable, veiled } from './veil.svelte'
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
    while (!this.moving && this.at < this.layers.length) history.pushState({ ordenDepth: ++this.at }, '')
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
  private listen() {
    if (this.listening) return
    this.listening = true
    this.at = depthOf(history.state)
    window.addEventListener('popstate', () => {
      if (this.moving) return
      dropLeaving()
      const left = this.at - depthOf(history.state)
      this.at -= left
      if (left > 0) for (const one of this.layers.splice(-left).reverse()) one.close()
      this.settle()
    })
  }
}
const backstack = new BackStack()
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
  if (typeof of === 'string') return held()
  const { source } = of
  const may = $derived(readable(source))
  $effect(() => (may ? held() : undefined))
}
export function cover(_source: Unlocked, open: boolean, close: () => void): (() => void) | undefined {
  return open ? overlays.show(close, undefined, null) : undefined
}
