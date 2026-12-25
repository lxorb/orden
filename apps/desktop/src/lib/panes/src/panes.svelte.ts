import { tick } from 'svelte'
import { unawaited } from '@orden/contracts'
import { successor } from './recency'
import { identifier, untilDragOver } from '../../platform/src/api'
import {
  type Along,
  canSplit,
  even,
  type Frame,
  type HeldTab,
  moveDivider,
  nextPane,
  paneToward,
  type Toward,
  pane,
  type Pane,
  paneIn,
  paneInUse,
  panesIn,
  settled,
  splitsIn,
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
  private front = $state.raw<{ pane: string; fills: boolean; unasked: boolean }>({
    pane: '',
    fills: false,
    unasked: true,
  })
  wide = $state(0)
  tall = $state(0)
  swapping = false
  swapped(run: () => void) {
    this.swapping = true
    run()
    unawaited(tick().then(() => (this.swapping = false)))
  }
  used: string[] = []
  sliding = $state.raw<{ split: string; at: number } | null>(null)
  dragging = $state.raw<Dragging | null>(null)
  landing = $state.raw<Landing | null>(null)
  land(where: Landing | null) {
    if (keyOf(this.landing) !== keyOf(where)) this.landing = where
  }
  dragged(what: Dragging, ended?: () => void) {
    this.dropped()
    this.dragging = what
    this.over = untilDragOver(() => {
      this.dropped()
      ended?.()
    })
  }
  dropped() {
    this.dragging = null
    this.landing = null
    this.over?.()
  }
  private over: (() => void) | null = null
  private readonly changed: () => void
  constructor(changed: () => void) {
    this.changed = changed
  }
  readonly all: Pane[] = $derived(panesIn(this.frame))
  readonly count: number = $derived(this.all.length)
  readonly focused: Pane = $derived(paneInUse(this.frame, this.front.pane))
  readonly focusedId: string = $derived(this.focused.id)
  get fills(): string | null {
    const { pane, fills } = this.front
    return fills && pane === this.focusedId ? pane : null
  }
  set fills(pane: string | null) {
    this.front = { ...this.front, pane: pane ?? this.focusedId, fills: pane !== null }
  }
  private work(pane: string) {
    this.front = { pane, fills: false, unasked: false }
  }
  get unasked(): boolean {
    return this.front.unasked
  }
  asked() {
    this.front = { ...this.front, unasked: false }
  }
  at(id: string): Pane | null {
    return paneIn(this.frame, id)
  }
  focus(id: string) {
    if (id === this.focusedId || !paneIn(this.frame, id)) return
    this.work(id)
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
    this.work(made.id)
    this.changed()
    return paneIn(this.frame, made.id)
  }
  left(id: string, tabs: readonly HeldTab[], place?: number) {
    const was = this.at(id)?.activeTabId
    const { id: pane, activeTabId } = this.focused
    const { frame, focusedId } = settled(this, id, tabs, (strip) => this.successorOf(strip, place))
    const stands = focusedId === pane && paneIn(frame, pane)?.activeTabId === activeTabId
    this.restore(frame, focusedId, this.unasked || !stands)
    const now = this.at(id)?.activeTabId
    if (now && now !== was) this.usedNow(now)
    this.changed()
  }
  resize(id: string, to: number, room: number, at = 0) {
    const split = splitsIn(this.frame).find((one) => one.id === id)
    if (split) moveDivider(split, at, to, room)
  }
  settle() {
    this.sliding = null
    this.changed()
  }
  equalise(id?: string) {
    for (const split of splitsIn(this.frame)) {
      if (id === undefined || split.id === id) split.parts = even(split.parts.map((one) => one.frame))
    }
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
    if (id === this.focusedId) this.asked()
    this.show(id, tabId)
  }
  show(id: string, tabId: string | null) {
    const one = paneIn(this.frame, id)
    if (!one || one.activeTabId === tabId) return
    one.activeTabId = tabId
    if (tabId) this.usedNow(tabId)
    else if (this.fills === id) this.fills = null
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
    this.frame = this.focused
    this.changed()
  }
  restore(frame: Frame, focusedId: string, unasked: boolean, fills = this.fills) {
    if (frame !== this.frame) this.frame = frame
    this.front = { pane: focusedId, fills: fills === focusedId && this.at(focusedId)?.activeTabId !== null, unasked }
  }
}
const keyOf = (where: Landing | null): string | null =>
  where && `${where.kind} ${where.paneId} ${where.kind === 'strip' ? (where.before ?? '') : where.zone}`
export type Around = 'others' | 'right'
export function closedAround<T extends { readonly id: string }>(strip: readonly T[], id: string, which: Around): T[] {
  const at = strip.findIndex((one) => one.id === id)
  if (at < 0) return []
  return which === 'right' ? strip.slice(at + 1) : strip.filter((one) => one.id !== id)
}
