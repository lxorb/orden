import { spendClick } from './spent-click'

interface Drag {
  move: (to: PointerEvent) => void
  drop: (at: PointerEvent) => void
  undone: () => void
}
export interface Grip {
  lift: (down: PointerEvent, node: HTMLElement, at: PointerEvent) => Drag | null
  takes?: (down: PointerEvent) => boolean
  slop?: number
  hold?: number
  along?: 'x'
  alone?: true
  cursor?: string
}
interface Offer {
  node: HTMLElement
  grip: Grip
  rests: boolean
  timer?: ReturnType<typeof setTimeout> | undefined
}
type Stage =
  | { is: 'pressed'; offers: readonly Offer[] }
  | { is: 'lifted' | 'moving'; node: HTMLElement; drag: Drag; grip: Grip }
  | { is: 'over'; moved: boolean; grip: Grip }
const FIELDS = "input:not([type='checkbox'], [type='radio']), textarea, select, [contenteditable]"
const HOLD_SLOP = 8
const isTouch = (event: PointerEvent) => event.pointerType === 'touch'
class Hand {
  private stage: Stage = { is: 'pressed', offers: [] }
  private readonly gone = new AbortController()
  constructor(readonly down: PointerEvent) {
    const { signal } = this.gone
    const how = { capture: true, signal }
    const own = (run: (event: PointerEvent) => void) => (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId) return
      if (this.stage.is !== 'pressed' && this.stage.grip.alone) event.stopPropagation()
      run(event)
    }
    window.addEventListener('pointermove', own(this.moved), how)
    window.addEventListener('pointerup', own(this.leave), how)
    window.addEventListener(
      'pointercancel',
      own(() => this.leave()),
      how,
    )
    window.addEventListener(
      'pointerdown',
      (event) => {
        if (event.isPrimary) this.leave()
        else if (this.stage.is === 'pressed') this.end()
      },
      how,
    )
    window.addEventListener('touchmove', keepsPage, { ...how, passive: false })
    window.addEventListener('keydown', this.keyed, how)
    window.addEventListener('contextmenu', this.menu, how)
    window.addEventListener('longpress', this.menu, how)
    window.addEventListener('orientationchange', () => this.end(), how)
    document.addEventListener('visibilitychange', () => document.hidden && this.leave(), how)
  }
  get carries(): boolean {
    return (this.stage.is === 'lifted' || this.stage.is === 'moving') && !this.stage.grip.along
  }
  offer(node: HTMLElement, grip: Grip) {
    if (this.stage.is !== 'pressed') return
    const rests = grip.hold !== undefined && isTouch(this.down)
    const offer: Offer = { node, grip, rests }
    if (!rests && !grip.slop) {
      this.lift(offer, 'moving')
      return
    }
    if (rests) offer.timer = setTimeout(() => this.lift(offer, 'lifted'), grip.hold)
    this.stage = { is: 'pressed', offers: [...this.stage.offers, offer] }
  }
  without(node: HTMLElement) {
    if (this.stage.is === 'pressed') this.narrow(this.stage.offers, (one) => one.node !== node)
    else if (this.stage.is !== 'over' && this.stage.node === node) this.end()
  }
  private narrow(offers: readonly Offer[], stays: (one: Offer) => boolean) {
    for (const one of offers) if (!stays(one)) clearTimeout(one.timer)
    this.stage = { is: 'pressed', offers: offers.filter(stays) }
  }
  private lift(offer: Offer, is: 'lifted' | 'moving', at = this.down) {
    if (this.stage.is === 'pressed') this.narrow(this.stage.offers, () => false)
    const { node, grip } = offer
    const drag = grip.lift(this.down, node, at)
    if (!drag) return
    this.stage = { is, node, drag, grip }
    const leaving = new MutationObserver(() => {
      if (!node.isConnected || node.closest('[inert]')) this.end()
    })
    leaving.observe(document, { subtree: true, childList: true, attributeFilter: ['inert'] })
    this.gone.signal.addEventListener('abort', () => leaving.disconnect())
    document.documentElement.classList.add('orden-unselectable')
    document.body.style.cursor = grip.cursor ?? ''
    try {
      node.setPointerCapture(this.down.pointerId)
    } catch {
      return
    }
  }
  private readonly moved = (event: PointerEvent) => {
    if (!(event.buttons & 1)) {
      this.leave(event)
      return
    }
    const across = Math.abs(event.clientX - this.down.clientX)
    const far = Math.hypot(across, event.clientY - this.down.clientY)
    if (this.stage.is === 'pressed') {
      const past = (one: Offer) => far > (one.rests ? HOLD_SLOP : (one.grip.slop ?? 0))
      const wins = (one: Offer) => past(one) && !one.rests && (!one.grip.along || across > far * Math.SQRT1_2)
      const { offers } = this.stage
      const won = offers.find(wins)
      if (won) this.lift(won, 'moving', event)
      else this.narrow(offers, (one) => !past(one))
    }
    if (this.stage.is === 'lifted' && far > HOLD_SLOP) this.stage = { ...this.stage, is: 'moving' }
    if (this.stage.is === 'moving') this.stage.drag.move(event)
  }
  readonly end = (at?: PointerEvent) => {
    const was = this.stage
    if (was.is === 'over') return
    if (was.is === 'pressed') {
      this.narrow(was.offers, () => false)
      return
    }
    this.stage = { is: 'over', moved: was.is === 'moving', grip: was.grip }
    document.documentElement.classList.remove('orden-unselectable')
    document.body.style.cursor = ''
    if (at && was.is === 'moving') was.drag.drop(at)
    else was.drag.undone()
  }
  private readonly leave = (at?: PointerEvent) => {
    this.gone.abort()
    hand = null
    if (this.stage.is === 'moving' || (this.stage.is === 'over' && this.stage.moved)) spendClick(this.down, true)
    this.end(at)
  }
  private readonly keyed = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !this.carries) return
    event.preventDefault()
    event.stopPropagation()
    this.end()
  }
  private readonly menu = (event: Event) => {
    if (this.stage.is !== 'moving') {
      this.end()
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
  }
}
let hand: Hand | null = null
export const isThumbCarrying = (): boolean => !!hand && isTouch(hand.down) && hand.carries
function keepsPage(event: TouchEvent) {
  if (isThumbCarrying() && event.cancelable) event.preventDefault()
}
export function drags(node: HTMLElement, given: Grip | null) {
  let grip = given
  const down = (event: PointerEvent) => {
    if (!grip || event.button !== 0 || (grip.takes && !grip.takes(event))) return
    const field = event.target instanceof Element ? event.target.closest(FIELDS) : null
    if (field && node.contains(field)) return
    if (hand && hand.down !== event) return
    hand ??= new Hand(event)
    hand.offer(node, grip)
  }
  const take = (next: Grip | null) => {
    grip = next
    node.style.setProperty('-webkit-touch-callout', grip?.hold === undefined ? '' : 'none')
    if (grip?.hold === undefined) node.removeEventListener('touchmove', keepsPage)
    else node.addEventListener('touchmove', keepsPage, { passive: false })
  }
  node.addEventListener('pointerdown', down)
  take(given)
  return {
    update: (next: Grip | null) => {
      take(next)
      if (!grip) hand?.without(node)
    },
    destroy: () => {
      node.removeEventListener('pointerdown', down)
      take(null)
      hand?.without(node)
    },
  }
}
