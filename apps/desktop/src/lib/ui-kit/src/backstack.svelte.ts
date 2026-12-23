import { untrack } from 'svelte'
import { overlays } from './overlays'
import { viewport } from './viewport.svelte'

interface Layer {
  close: () => void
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
  open(close: () => void, under = false): () => void {
    this.listen()
    const layer = { close }
    if (under) this.layers.unshift(layer)
    else this.layers.push(layer)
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
      landed(() => setTimeout(() => this.settle())),
    )
  }
  private listen() {
    if (this.listening) return
    this.listening = true
    this.at = depthOf(history.state)
    window.addEventListener('popstate', () => {
      if (this.moving) return
      const left = this.at - depthOf(history.state)
      this.at -= left
      if (left > 0) for (const one of this.layers.splice(-left).reverse()) one.close()
      this.settle()
    })
  }
}
const backstack = new BackStack()
export function closeOnBack(open: boolean, close: () => void, under = false): (() => void) | undefined {
  if (!open || !viewport.touch) return
  return backstack.open(close, under)
}
type Rest = Parameters<typeof overlays.show> extends [unknown, ...infer More] ? More : never
export function layer(open: true, close: () => void, ...rest: Rest): () => void
export function layer(open: boolean, close: () => void, ...rest: Rest): (() => void) | undefined
export function layer(open: boolean, close: () => void, ...rest: Rest): (() => void) | undefined {
  if (!open) return
  return untrack(() => {
    const uncover = overlays.show(close, ...rest)
    const stay = viewport.touch ? backstack.open(close) : undefined
    return () => {
      uncover()
      stay?.()
    }
  })
}
export function cover(open: boolean, close: () => void): (() => void) | undefined {
  return open ? overlays.show(close, undefined, null) : undefined
}
