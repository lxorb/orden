import { providePort } from '@orden/contracts'
import { imeTook } from './keys'
import { judgeTouches } from './palm'
import { layerHolds } from './portal'

export const OPENED = 'data-opened'
const OPENS_WITHIN = 2000
interface Open {
  close: () => void
  holds: Holds | undefined
  from: Opener | null
  said: string | null
  kind: 'layer' | 'beside' | 'peek'
  place: number
}
let places = 0
export const nextPlace = () => ++places
export function placed<T extends { place: number }>(stack: T[], one: T) {
  const over = stack.findIndex((other) => other.place > one.place)
  stack.splice(over < 0 ? stack.length : over, 0, one)
}
export type Opener = Pick<Element, 'contains'> &
  Partial<Pick<Element, 'getAttribute' | 'setAttribute' | 'removeAttribute'>> & {
    focus?: () => void
  }
export type Holds = () => readonly (Pick<Element, 'contains'> | null | undefined)[]
interface Pointed {
  target: EventTarget | null
}
interface Press {
  preventDefault: () => void
  stopImmediatePropagation: () => void
}
class Overlays {
  private readonly stack: Open[] = []
  private readonly cards = new Set<() => void>()
  private shutBy: { holds: Holds; from: Opener | null }[] = []
  private clicking: Opener | null = null
  private forgetting: ReturnType<typeof setTimeout> | undefined
  private fresh = false
  beforePress: (() => void) | null = null
  dropLeaving: (() => void) | null = null
  private readonly watchers = new Set<() => void>()
  show(
    close: () => void,
    holds?: Holds,
    from: Opener | null = this.opener(),
    keepsFocus = false,
    place = nextPlace(),
  ): () => void {
    return this.push({ close, holds, from, kind: keepsFocus ? 'beside' : 'layer', place })
  }
  peek(close: () => void, holds?: Holds): () => void {
    return this.push({ close, holds, from: null, kind: 'peek', place: nextPlace() })
  }
  card(close: () => void): () => void {
    this.cards.add(close)
    return () => this.cards.delete(close)
  }
  private push(given: Omit<Open, 'said'>): () => void {
    const { from } = given
    const entry: Open = { ...given, said: from?.getAttribute?.('aria-expanded') ?? null }
    placed(this.stack, entry)
    if (from?.setAttribute) {
      from.setAttribute('aria-expanded', 'true')
      from.setAttribute(OPENED, '')
    }
    this.said()
    return () => {
      const at = this.stack.indexOf(entry)
      if (at >= 0) this.stack.splice(at, 1)
      this.release(entry)
      this.said()
    }
  }
  private release(entry: Open) {
    const from = entry.from
    entry.from = null
    if (!from?.setAttribute) return
    from.removeAttribute?.(OPENED)
    if (entry.said === null) from.removeAttribute?.('aria-expanded')
    else from.setAttribute('aria-expanded', entry.said === 'true' ? 'false' : entry.said)
  }
  hear(page: Pick<Window, 'addEventListener'>) {
    page.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !imeTook(event)) this.escape(event)
    })
    page.addEventListener('pointerdown', (event) => this.pressed(event), true)
    page.addEventListener('click', (event) => this.clicked(event), true)
    page.addEventListener('blur', () => this.away())
  }
  watch(tell: () => void): () => void {
    this.watchers.add(tell)
    return () => this.watchers.delete(tell)
  }
  private said() {
    for (const tell of this.watchers) tell()
  }
  get depth(): number {
    return this.stack.length
  }
  get layers(): number {
    return this.stack.filter((one) => one.kind !== 'peek').length
  }
  get keyed(): number {
    return this.stack.filter((one) => one.kind === 'layer').length
  }
  opener(inside?: Element | null): Opener | null {
    const one = this.clicking
    if (one && inside?.contains(one as unknown as Node)) return null
    if (!one || this.fresh) return one
    const popup = one.getAttribute?.('aria-haspopup')
    return popup && popup !== 'false' ? one : null
  }
  pressed(press: Pointed) {
    this.beforePress?.()
    this.dropLeaving?.()
    this.shutBy = []
    this.clicking = null
    const target = nodeOf(press)
    for (let at = this.stack.length - 1; at >= 0; at--) {
      const one = this.stack[at]
      if (!one?.holds) return
      if (target && one.holds().some((held) => holds(held, target))) return
      this.shutBy.push({ holds: one.holds, from: one.from })
      this.shut(one)
    }
  }
  clicked(click: Pointed & Press) {
    this.dropLeaving?.()
    const shut = this.shutBy
    this.shutBy = []
    const target = nodeOf(click)
    if (!target) return
    const landed = (held: Pick<Element, 'contains'> | null | undefined) => layerHolds(held, target)
    if (shut.some((one) => landed(one.from) || one.holds().some(landed))) {
      spend(click)
      return
    }
    let at = this.stack.length - 1
    while (at >= 0 && !onItsOpener(this.stack[at], target)) at--
    if (at >= 0) {
      spend(click)
      for (let top = this.stack.at(-1); top && this.stack.length > at; top = this.stack.at(-1)) {
        this.shut(top)
      }
      return
    }
    this.clicking = controlOf(target)
    clearTimeout(this.forgetting)
    this.forgetting = setTimeout(() => (this.clicking = null), OPENS_WITHIN)
    this.fresh = true
    setTimeout(() => (this.fresh = false), 0)
  }
  away() {
    for (let top = this.stack.at(-1); top?.holds && top.kind !== 'beside'; top = this.stack.at(-1)) this.shut(top)
  }
  clear(): void {
    const top = this.stack.at(-1)
    const [card] = this.cards
    if (!top && !card) return
    try {
      if (top) this.shut(top)
      else if (card && this.cards.delete(card)) card()
    } finally {
      this.clear()
    }
  }
  private shut(one: Open) {
    this.stack.splice(this.stack.indexOf(one), 1)
    this.release(one)
    this.said()
    one.close()
  }
  escape(press?: Press): boolean {
    this.dropLeaving?.()
    const top = this.stack.pop()
    if (!top) return false
    const from = top.from
    this.release(top)
    this.said()
    press?.preventDefault()
    press?.stopImmediatePropagation()
    top.close()
    if (from?.focus) setTimeout(() => nowhere() && from.focus?.(), 0)
    return true
  }
}
function onItsOpener(one: Open | undefined, target: Node): boolean {
  const from = one?.from
  if (!from || !layerHolds(from, target)) return false
  const own = one.holds?.() ?? []
  return !own.some(
    (held) => held && held !== from && !held.contains(from as unknown as Node) && layerHolds(held, target),
  )
}
function holds(held: Pick<Element, 'contains'> | null | undefined, target: Node): boolean {
  if (!layerHolds(held, target)) return false
  return held !== target || typeof getComputedStyle !== 'function' || !bare(target)
}
function bare(node: Node): boolean {
  if (typeof Element === 'undefined' || !(node instanceof Element)) return false
  const style = getComputedStyle(node)
  const none = (value: string) => value === 'none' || value === ''
  return style.backgroundColor === 'rgba(0, 0, 0, 0)' && none(style.backgroundImage) && none(style.borderTopStyle)
}
function spend(press: Press) {
  press.preventDefault()
  press.stopImmediatePropagation()
}
const CONTROL = 'button, [role="button"], a[href], summary, [aria-haspopup]'
function controlOf(target: Node): Opener | null {
  const element = typeof Element !== 'undefined' && target instanceof Element ? target : null
  return element?.closest(CONTROL) ?? null
}
function nowhere(): boolean {
  if (typeof document === 'undefined') return false
  const on = document.activeElement
  return !on || on === document.body || !on.isConnected
}
function nodeOf(press: Pointed): Node | null {
  return typeof Node !== 'undefined' && press.target instanceof Node ? press.target : null
}
export const overlays = new Overlays()
providePort('shell.card', (close) => overlays.card(close))
if (typeof window !== 'undefined' && 'addEventListener' in window) {
  judgeTouches(window)
  overlays.hear(window)
}
