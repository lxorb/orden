import { DIVIDER, type MenuEntry, walkableRows } from './menu-item'

export const POINTING = 'data-pointing'
interface MenuOptions {
  title?: string
  near?: boolean
  keepFocus?: boolean
  up?: boolean
  keys?: boolean
  sub?: boolean
  until?: AbortSignal
  opener?: Element | null
}
class ContextMenu {
  open = $state(false)
  x = $state(0)
  y = $state(0)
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
  private shown = 0
  private root = $state(0)
  get which(): number {
    return this.open ? this.root : 0
  }
  show(event: MouseEvent, items: MenuEntry[], options: MenuOptions = {}): number {
    event.preventDefault()
    event.stopPropagation()
    const usable = trim(items)
    if (!usable.length || options.until?.aborted) return 0
    this.items = usable
    const shown = ++this.shown
    if (!options.sub || !this.open) this.root = shown
    this.title = options.title ?? null
    this.near = !!options.near
    this.keepFocus = !!options.keepFocus
    this.up = !!options.up
    this.keys = options.keys ?? !pointing()
    this.lit = this.keys && this.keepFocus ? (walkableRows(usable)[0] ?? -1) : -1
    this.from = event.type === 'click' ? openerOf(event) : null
    if (!options.sub || !this.open) this.opener = options.opener ?? this.from
    const under = this.from?.getBoundingClientRect()
    this.x = under ? under.left : event.clientX
    this.y = under ? (this.up ? under.top : under.bottom) : event.clientY
    this.heldAt = event.buttons ? { x: event.clientX, y: event.clientY } : null
    this.open = true
    options.until?.addEventListener(
      'abort',
      () => {
        if (this.shown === shown) this.hide()
      },
      { once: true },
    )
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
interface Box {
  left: number
  right: number
  top: number
  bottom: number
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
  #want: K | null = null
  #timer: ReturnType<typeof setTimeout> | null = null
  #last: Point | null = null
  readonly #change: (key: K | null) => void
  readonly #box: () => Box | null | undefined
  constructor(change: (key: K | null) => void, box: () => Box | null | undefined) {
    this.#change = change
    this.#box = box
  }
  hover(key: K | null, at: Point) {
    const from = this.#last
    this.#last = at
    if (key === this.open) {
      this.#cancel()
      return
    }
    const box = this.open === null ? null : this.#box()
    if (from && box && aimsAt(from, at, box)) {
      this.#later(key, SUBMENU_AIM)
      return
    }
    if (this.#timer !== null && this.#want === key) return
    this.#later(key, SUBMENU_DELAY)
  }
  stay() {
    this.#cancel()
  }
  leave() {
    this.#cancel()
    this.#last = null
  }
  now(key: K | null) {
    this.#cancel()
    this.#set(key)
  }
  reset() {
    this.#cancel()
    this.#last = null
    this.open = null
  }
  #later(key: K | null, wait: number) {
    this.#cancel()
    this.#want = key
    this.#timer = setTimeout(() => {
      this.#timer = null
      this.#set(key)
    }, wait)
  }
  #cancel() {
    if (this.#timer !== null) clearTimeout(this.#timer)
    this.#timer = null
  }
  #set(key: K | null) {
    if (key === this.open) return
    this.open = key
    this.#change(key)
  }
}
