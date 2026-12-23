import { without } from '../../platform/src/api'
import type { Landing } from '../../panes/src/api'
import { clampedStart, gathered, moved, type Named, nearestSlot, reorderSlack } from './layout'

export const THRESHOLD = 10
export interface Press {
  pointer: number
  tabId: string
  ids: readonly string[]
  plain: boolean
  along: number
  x: number
  y: number
  grab: number
  grabY: number
  finger: boolean
}
export interface Frame {
  order: readonly Named[]
  widths: readonly number[]
  room: number
}
export type Ending =
  | { kind: 'click' }
  | { kind: 'moved'; tabId: string; ids: string[]; from: number; to: number; before: string | null }
  | { kind: 'out'; tabId: string; ids: string[] }
export class TabDrag {
  tabId = $state<string | null>(null)
  out = $state(false)
  pointer = $state({ x: 0, y: 0 })
  private along = $state(0)
  private before = $state<string | null>(null)
  private press: Press | null = null
  private turned = 0
  constructor(private readonly frame: () => Frame) {}
  get on(): boolean {
    return this.tabId !== null
  }
  get pressing(): Press | null {
    return this.press
  }
  get ids(): string[] {
    if (this.tabId === null) return []
    const carried = this.press?.ids ?? []
    return this.frame().order.flatMap((one) => (carried.includes(one.id) ? [one.id] : []))
  }
  private get strip() {
    const { order, widths } = this.frame()
    return gathered(order, widths, this.ids, this.tabId ?? '')
  }
  get x(): number {
    const { widths, from, before } = this.strip
    return clampedStart(this.along - (this.press?.grab ?? 0) - before, widths[from] ?? 0, this.frame().room)
  }
  get slot(): number {
    const { order, widths, from } = this.strip
    const rest = order.filter((_, at) => at !== from)
    const at = this.before === null ? rest.length : rest.findIndex((one) => one.id === this.before)
    return at < 0 ? nearestSlot(widths, from, this.x) : at
  }
  get laid(): { order: Named[]; widths: number[] } {
    const { order, widths, from } = this.strip
    const { slot } = this
    return { order: moved(order, from, slot), widths: moved(widths, from, slot) }
  }
  private aim(slot: number) {
    const { order, from } = this.strip
    this.before = order.filter((_, at) => at !== from)[slot]?.id ?? null
  }
  down(press: Press) {
    this.press = press
    this.turned = press.along
  }
  move(along: number, x: number, y: number, inside: boolean): boolean {
    const press = this.press
    if (!press) return false
    this.pointer = { x, y }
    this.along = along
    if (!this.on) {
      if (Math.hypot(x - press.x, y - press.y) <= THRESHOLD) return false
      this.tabId = press.tabId
      this.aim(this.strip.from)
    }
    if (!inside) {
      this.out = true
      return true
    }
    const { widths, from } = this.strip
    const { slot } = this
    const nearest = nearestSlot(widths, from, this.x, slot)
    const turns = nearest !== slot && Math.abs(along - this.turned) > reorderSlack(widths[from] ?? 0)
    if (this.out || turns) {
      this.aim(nearest)
      this.turned = along
    }
    this.out = false
    return true
  }
  release(): Ending {
    const { tabId, ids, out } = this
    let ending: Ending = { kind: 'click' }
    if (tabId !== null && out) ending = { kind: 'out', tabId, ids }
    else if (tabId !== null) {
      const { slot, laid } = this
      const before = laid.order[slot + 1]?.id ?? null
      ending = { kind: 'moved', tabId, ids, from: this.strip.from, to: slot, before }
    }
    this.cancel()
    return ending
  }
  cancel() {
    this.press = null
    this.tabId = null
    this.out = false
  }
}
export interface Strip {
  landingAt(clientX: number): Landing
  top(): number
}
let strips: Partial<Record<string, Strip>> = {}
export function register(paneId: string, strip: Strip): () => void {
  strips[paneId] = strip
  return () => {
    if (strips[paneId] === strip) strips = without(strips, paneId)
  }
}
export const keyOf = (where: Landing | null): string =>
  !where
    ? ''
    : where.kind === 'strip'
      ? `strip:${where.paneId}:${where.before ?? ''}`
      : `pane:${where.paneId}:${where.zone}`
export function stripOf(paneId: string): Strip | undefined {
  return strips[paneId]
}
let arriving: { tabId: string; left: number; top: number } | null = null
export function handOver(tabId: string, left: number, top: number) {
  arriving = { tabId, left, top }
}
export function arrival(tabId: string): { left: number; top: number } | null {
  if (arriving?.tabId !== tabId) return null
  const where = arriving
  arriving = null
  return where
}
export const picks: { loaded: typeof import('./picking.svelte') | null } = $state({
  loaded: null,
})
