import { flushSync, untrack } from 'svelte'
import { heldWhileShown } from '../../platform/src/api'
import { type Holds, nextPlace, type Opener, overlays, placed } from './overlays'
import { viewport } from './viewport.svelte'

interface Layer {
  close: () => unknown
  place: number
  gone: boolean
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
  open(close: () => unknown, place: number): () => void {
    this.listen()
    const layer = { close, place, gone: false }
    placed(this.layers, layer)
    this.grow()
    return () => {
      layer.gone = true
      const index = this.layers.indexOf(layer)
      if (index < 0) return
      this.layers.splice(index, 1)
      this.later()
    }
  }
  private back(layer: Layer) {
    const going = layer.close()
    const stay = () => {
      flushSync()
      if (!layer.gone) placed(this.layers, layer)
    }
    if (going instanceof Promise)
      void going.finally(() => {
        stay()
        this.later()
      })
    else stay()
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
      if (left > 0) for (const one of this.layers.splice(-left).reverse()) this.back(one)
      this.settle()
    })
  }
}
const backstack = new BackStack()
export function closeOnBack(open: boolean, close: () => unknown, under = false): (() => void) | undefined {
  if (!open || !viewport.touch) return
  const place = under ? -nextPlace() : nextPlace()
  return heldWhileShown(() => backstack.open(close, place))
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
type Rest = [holds?: Holds | undefined, from?: Opener | null | undefined, keepsFocus?: boolean]
export function layer(open: true, close: () => void, ...rest: Rest): () => void
export function layer(open: boolean, close: () => void, ...rest: Rest): (() => void) | undefined
export function layer(
  open: boolean,
  close: () => void,
  ...[holds, from = untrack(() => overlays.opener()), keepsFocus]: Rest
): (() => void) | undefined {
  if (!open) return
  const inEffect = $effect.tracking()
  const place = nextPlace()
  return heldWhileShown(() => {
    const put = () => {
      const uncover = overlays.show(shut, holds, from, keepsFocus, place)
      const stay = viewport.touch ? backstack.open(shut, place) : undefined
      return () => {
        uncover()
        stay?.()
      }
    }
    const one: Mounted = { heard: asked, off: null }
    const shut = () => {
      one.off?.()
      one.off = null
      untrack(() => (asked += 1))
      close()
    }
    one.off = put()
    if (!inEffect) return () => one.off?.()
    $effect(() => {
      one.heard = asked
      untrack(() => (one.off ??= put()))
    })
    mounted.push(one)
    return () => {
      mounted = mounted.filter((other) => other !== one)
      one.off?.()
    }
  })
}
export function cover(open: boolean, close: () => void): (() => void) | undefined {
  return open ? overlays.show(close, undefined, null) : undefined
}
