import { without } from '../../platform/src/api'
import type { Landing } from '../../panes/src/api'
import { landingOver } from '../../workspace/src/api'
import { clampedStart, gathered, moved, type Named, nearestSlot, reorderSlack } from './layout'

export const THRESHOLD = 10
export interface Held {
  tabId: string
  ids: readonly string[]
  along: number
  grab: number
  grabY: number
}
export interface Frame {
  order: readonly Named[]
  widths: readonly number[]
  room: number
}
export type Ending =
  | { kind: 'moved'; tabId: string; ids: string[]; from: number; to: number; before: string | null }
  | { kind: 'out'; tabId: string; ids: string[] }
export class TabDrag {
  held = $state.raw<Held | null>(null)
  out = $state(false)
  pointer = $state({ x: 0, y: 0 })
  private along = $state(0)
  private before = $state<string | null>(null)
  private turned = 0
  constructor(private readonly frame: () => Frame) {}
  get on(): boolean {
    return this.held !== null
  }
  get tabId(): string | null {
    return this.held?.tabId ?? null
  }
  get ids(): string[] {
    const carried = this.held?.ids ?? []
    return this.frame().order.flatMap((one) => (carried.includes(one.id) ? [one.id] : []))
  }
  private get strip() {
    const { order, widths } = this.frame()
    return gathered(order, widths, this.ids, this.tabId ?? '')
  }
  get x(): number {
    const { widths, from, before } = this.strip
    return clampedStart(this.along - (this.held?.grab ?? 0) - before, widths[from] ?? 0, this.frame().room)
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
  lift(held: Held) {
    this.held = held
    this.along = this.turned = held.along
    this.aim(this.strip.from)
  }
  move(along: number, x: number, y: number, inside: boolean) {
    this.pointer = { x, y }
    this.along = along
    if (!inside) {
      this.out = true
      return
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
  }
  release(): Ending {
    const { ids, out, slot, laid } = this
    const { from } = this.strip
    const tabId = this.tabId ?? ''
    this.cancel()
    if (out) return { kind: 'out', tabId, ids }
    return { kind: 'moved', tabId, ids, from, to: slot, before: laid.order[slot + 1]?.id ?? null }
  }
  cancel() {
    this.held = null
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
export function stripOf(paneId: string): Strip | undefined {
  return strips[paneId]
}
export function landingAt(x: number, y: number, tabId: string, paneId: string): Landing | null {
  const [under] = document.elementsFromPoint(x, y)
  const other = under?.closest<HTMLElement>('[data-strip]')
  if (other) {
    const id = other.dataset.strip ?? ''
    return id === paneId ? null : (stripOf(id)?.landingAt(x) ?? null)
  }
  const landing = landingOver(under, { clientX: x, clientY: y }, tabId)
  if (landing?.zone !== 'middle') return landing
  return landing.paneId === paneId || under?.closest('[data-chat-drop]') ? null : landing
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
