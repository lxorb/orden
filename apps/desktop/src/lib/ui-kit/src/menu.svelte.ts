import type { Source } from '@orden/contracts'
import { DIVIDER, type MenuEntry, walkableRows } from './menu-item'
import type { Box } from './popup-room'
import { readable } from './backstack.svelte'
import { boxOf } from './portal'

export const POINTING = 'data-pointing'
interface MenuOptions {
  title?: string
  near?: boolean
  keepFocus?: boolean
  up?: boolean
  keys?: boolean
  sub?: boolean
  opener?: Element | null
}
class ContextMenu {
  open = $state(false)
  source = $state.raw<Source>('app')
  at = $state.raw<Box>({ left: 0, top: 0, right: 0, bottom: 0 })
  items = $state.raw<MenuEntry[]>([])
  title = $state<string | null>(null)
  near = $state(false)
  keepFocus = $state(false)
  up = $state(false)
  keys = $state(false)
  lit = $state(-1)
  heldAt: { x: number; y: number } | null = null
  from: Element | null = null
  opener: Element | null = null
  private root = $state(0)
  get which(): number {
    return this.open ? this.root : 0
  }
  show(source: Source, event: MouseEvent, items: MenuEntry[], options: MenuOptions = {}): number {
    event.preventDefault()
    event.stopPropagation()
    const usable = trim(items)
    if (!usable.length || !readable(source)) return 0
    this.source = source
    this.items = usable
    if (!options.sub || !this.open) this.root++
    this.title = options.title ?? null
    this.near = !!options.near
    this.keepFocus = !!options.keepFocus
    this.up = !!options.up
    this.keys = options.keys ?? !pointing()
    this.lit = this.keys && this.keepFocus ? (walkableRows(usable)[0] ?? -1) : -1
    this.from = event.type === 'click' ? openerOf(event) : null
    if (!options.sub || !this.open) this.opener = options.opener ?? this.from
    const { clientX: x, clientY: y } = event
    this.at = this.from ? boxOf(this.from) : { left: x, top: y, right: x, bottom: y }
    this.heldAt = event.buttons ? { x: event.clientX, y: event.clientY } : null
    this.open = true
    return this.root
  }
  replace(items: MenuEntry[]) {
    if (this.open) this.items = trim(items)
  }
  hide() {
    this.open = false
  }
}
export function pointing(): boolean {
  return typeof document !== 'undefined' && document.documentElement.hasAttribute(POINTING)
}
let inApp = 0
let onPage = Number.NEGATIVE_INFINITY
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function')
  window.addEventListener('pointermove', (event) => event.isTrusted && (inApp = Math.max(inApp, event.timeStamp)), {
    capture: true,
    passive: true,
  })
export function pointerToPage(since: number): boolean {
  onPage = Math.max(onPage, performance.now() - Math.max(0, since))
  return onPage >= inApp
}
export function pointerOn(node: Element): boolean {
  return inApp > onPage && node.matches(':hover')
}
function openerOf(event: MouseEvent): Element | null {
  const at = event.currentTarget ?? event.target
  if (typeof Element === 'undefined' || !(at instanceof Element)) return null
  return at.closest('button, [role="button"], a[href], [aria-haspopup]')
}
const standsApart = (one: unknown): boolean =>
  typeof one === 'object' && one !== null && 'apart' in one && one.apart === true
export function trim<T>(items: readonly (T | typeof DIVIDER)[]): (T | typeof DIVIDER)[] {
  const groups: T[][] = [[]]
  for (const item of items) {
    if (item !== DIVIDER) groups[groups.length - 1]?.push(item)
    else if (groups[groups.length - 1]?.length) groups.push([])
  }
  const kept = groups.filter((group) => group.length)
  return kept.flatMap((group, at) => {
    const before = kept[at - 1]
    const parted = before && (before.length > 1 || standsApart(before[0])) && group.length > 1
    return parted ? [DIVIDER, ...group] : group
  })
}
export const menu = new ContextMenu()
$effect.root(() => {
  $effect(() => {
    if (!readable(menu.source)) menu.hide()
  })
})
export type TextField = HTMLInputElement | HTMLTextAreaElement
const TEXT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number'])
export function textFieldOf(target: EventTarget | null): TextField | null {
  if (target instanceof HTMLTextAreaElement) return target
  if (target instanceof HTMLInputElement && TEXT_TYPES.has(target.type)) return target
  return null
}
interface Point {
  x: number
  y: number
}
export const SUBMENU_DELAY = 150
export const SUBMENU_AIM = 400
const SLACK = 6

export function aimsAt(from: Point, to: Point, box: Box): boolean {
  if (to.x >= box.left && to.x <= box.right && to.y >= box.top && to.y <= box.bottom) return true
  const toRight = box.left >= from.x - SLACK
  if (!toRight && box.right > from.x + SLACK) return false
  const edge = toRight ? box.left : box.right
  if ((to.x - from.x) * (toRight ? 1 : -1) <= 0) return false
  const top = { x: edge, y: box.top - SLACK }
  const bottom = { x: edge, y: box.bottom + SLACK }
  const side = (a: Point, b: Point) => (b.x - a.x) * (to.y - a.y) - (b.y - a.y) * (to.x - a.x)
  const one = side(from, top)
  const two = side(top, bottom)
  const three = side(bottom, from)
  return (one >= 0 && two >= 0 && three >= 0) || (one <= 0 && two <= 0 && three <= 0)
}
export class Submenu<K> {
  open = $state<K | null>(null)
  private waiting: { key: K | null; timer: ReturnType<typeof setTimeout> } | null = null
  private last: Point | null = null
  constructor(
    private readonly change: (key: K | null) => void,
    private readonly box: () => Box | null | undefined,
  ) {}
  hover(key: K | null, at: Point) {
    const from = this.last
    this.last = at
    if (key === this.open) {
      this.stay()
      return
    }
    const box = this.open === null ? null : this.box()
    const aimed = !!from && !!box && aimsAt(from, at, box)
    if (!aimed && this.waiting?.key === key) return
    this.stay()
    this.waiting = { key, timer: setTimeout(() => this.now(key), aimed ? SUBMENU_AIM : SUBMENU_DELAY) }
  }
  stay() {
    clearTimeout(this.waiting?.timer)
    this.waiting = null
  }
  leave() {
    this.stay()
    this.last = null
  }
  now(key: K | null) {
    this.stay()
    if (key === this.open) return
    this.open = key
    this.change(key)
  }
  reset() {
    this.leave()
    this.open = null
  }
}
