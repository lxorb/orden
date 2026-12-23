import { successor } from './recency'
import { identifier } from '../../platform/src/api'
import {
  type Along,
  canSplit,
  even,
  type Frame,
  moveDivider,
  nextPane,
  paneToward,
  type Toward,
  pane,
  type Pane,
  paneIn,
  panesIn,
  splitsIn,
  withoutPane,
  withSplit,
} from './pane-tree'
import type { Zone } from './zones'

export type Landing =
  { kind: 'strip'; paneId: string; before: string | null } | { kind: 'pane'; paneId: string; zone: Zone }
export interface Dragging {
  tabId: string | null
}
export class Panes {
  frame = $state<Frame>(pane(identifier()))
  focusedId = $state('')
  wide = $state(0)
  tall = $state(0)
  fills = $state<string | null>(null)
  swapping = false
  used: string[] = []
  sliding = $state<string | null>(null)
  steady = $state<number | null>(null)
  dragging = $state.raw<Dragging | null>(null)
  landing = $state.raw<Landing | null>(null)
  dragged(what: Dragging, ended?: () => void) {
    this.settled()
    this.dragging = what
    const over = new AbortController()
    const done = () => {
      this.settled()
      this.dragging = null
      this.landing = null
      ended?.()
    }
    const moved = (event: PointerEvent) => {
      if (event.buttons === 0) done()
    }
    window.addEventListener('dragend', done, { signal: over.signal })
    window.addEventListener('drop', done, { signal: over.signal })
    window.addEventListener('pointerdown', done, { capture: true, signal: over.signal })
    window.addEventListener('pointermove', moved, { capture: true, signal: over.signal })
    this.settling = () => over.abort()
  }
  dropped() {
    this.settled()
    this.dragging = null
    this.landing = null
  }
  private settled() {
    this.settling?.()
    this.settling = null
  }
  private settling: (() => void) | null = null
  private readonly changed: () => void
  constructor(changed: () => void) {
    const first = pane(identifier())
    this.frame = first
    this.focusedId = first.id
    this.changed = changed
  }
  readonly all: Pane[] = $derived(panesIn(this.frame))
  readonly count: number = $derived(this.all.length)
  readonly focused: Pane = $derived.by(() => {
    const [first] = this.all
    return paneIn(this.frame, this.focusedId) ?? first ?? pane(this.focusedId)
  })
  at(id: string): Pane | null {
    return paneIn(this.frame, id)
  }
  focus(id: string) {
    if (id === this.focusedId || !paneIn(this.frame, id)) return
    this.focusedId = id
    this.changed()
  }
  focusNext() {
    const next = nextPane(this.frame, this.focusedId)
    if (next) this.focus(next.id)
  }
  focusToward(toward: Toward): Pane | null {
    const next = paneToward(this.frame, this.focusedId, toward)
    if (next) this.focus(next.id)
    return next
  }
  private readonly fits: string = $derived.by(() => {
    const room = { width: this.wide || Infinity, height: this.tall || Infinity }
    const ways: Along[] = ['row', 'column']
    return ways
      .flatMap((along) =>
        this.all.filter(({ id }) => canSplit(this.frame, id, along, room)).map(({ id }) => along + id),
      )
      .join(' ')
  })
  splittable(along: Along, id: string = this.focusedId): boolean {
    return this.fits.split(' ').includes(along + id)
  }
  split(along: Along, id: string = this.focusedId, near = false): Pane | null {
    if (!this.splittable(along, id)) return null
    const made = pane(identifier())
    this.frame = withSplit(this.frame, id, along, made, identifier(), near)
    this.focusedId = made.id
    this.changed()
    return paneIn(this.frame, made.id)
  }
  close(id: string): boolean {
    if (this.count < 2) return false
    const at = this.all.findIndex((one) => one.id === id)
    this.frame = withoutPane(this.frame, id)
    if (this.focusedId === id) this.focusedId = (this.all[at - 1] ?? this.all[0])?.id ?? id
    this.changed()
    return true
  }
  resize(id: string, to: number, room: number, at = 0) {
    const split = splitsIn(this.frame).find((one) => one.id === id)
    if (split) moveDivider(split, at, to, room)
  }
  settle() {
    this.sliding = null
    this.changed()
  }
  equalise(id: string) {
    const split = splitsIn(this.frame).find((one) => one.id === id)
    if (!split) return
    split.parts = even(split.parts.map((one) => one.frame))
    this.changed()
  }
  setLinked(id: string, on: boolean) {
    const one = paneIn(this.frame, id)
    if (!one || one.linked === on) return
    one.linked = on
    this.changed()
  }
  setStacked(id: string, on: boolean) {
    const one = paneIn(this.frame, id)
    if (!one || one.stacked === on) return
    one.stacked = on
    this.changed()
  }
  activate(id: string, tabId: string | null) {
    const one = paneIn(this.frame, id)
    if (!one || one.activeTabId === tabId) return
    one.activeTabId = tabId
    if (tabId) this.usedNow(tabId)
    this.changed()
  }
  deselect(id: string) {
    const was = paneIn(this.frame, id)?.activeTabId
    if (!was) return
    this.usedNow(was)
    this.activate(id, null)
  }
  lastOf(strip: readonly string[]): string | null {
    return this.used.find((id) => strip.includes(id)) ?? null
  }
  successorOf(left: readonly string[], at?: number): string | null {
    return successor(left, this.used, at)
  }
  arrived(tabIds: readonly string[]) {
    for (const id of tabIds) this.usedNow(id)
  }
  recall(order: readonly string[]) {
    this.used = [...this.used, ...order.filter((id) => !this.used.includes(id))].slice(0, 200)
  }
  private usedNow(tabId: string) {
    this.used = [tabId, ...this.used.filter((one) => one !== tabId)].slice(0, 200)
  }
  collapse() {
    if (this.count < 2) return
    const kept = this.focused
    this.frame = kept
    this.focusedId = kept.id
    this.changed()
  }
  restore(frame: Frame, focusedId: string) {
    this.frame = frame
    this.focusedId = paneIn(frame, focusedId) ? focusedId : (panesIn(frame)[0]?.id ?? focusedId)
  }
}
export type Around = 'others' | 'right' | 'all'
export function closedAround<T extends { readonly id: string }>(strip: readonly T[], id: string, which: Around): T[] {
  const at = strip.findIndex((one) => one.id === id)
  if (at < 0) return []
  return which === 'all' ? [...strip] : which === 'right' ? strip.slice(at + 1) : strip.filter((one) => one.id !== id)
}
export function closeAfterLabel(): string {
  return 'Close tabs to the right'
}
