import { flushSync } from 'svelte'
import { fromEdge, opensDrawer, ownsGesture, SETTLE_MAX, SETTLE_MIN, settleOpen } from './swipe'
import { dur } from '../../platform/src/api'
import { isThumbCarrying, viewport, fullscreen } from '../../ui-kit/src/api'
import { CLAIM, claimsGesture, drawer, isFinger, rightDrawer } from './drawer.svelte'

type Drawer = typeof drawer
type Hand =
  | { readonly kind: 'away' }
  | { readonly kind: 'waits'; readonly x: number; readonly y: number; readonly at: number; readonly could: Drawer[] }
  | {
      readonly kind: 'drags'
      readonly drawer: Drawer
      readonly from: number
      readonly base: number
      readonly x: number
      readonly at: number
      readonly velocity: number
    }
const both = [drawer, rightDrawer]
export function followDrawers(host: HTMLElement): () => void {
  let hand: Hand = { kind: 'away' }
  let pointer = 'touch'
  const edge = edgeWidth()
  const single = (event: TouchEvent) => (event.touches.length === 1 ? event.touches[0] : undefined)
  const letGo = () => {
    hand = { kind: 'away' }
    for (const one of both) one.held = false
  }
  const onPointerDown = (event: PointerEvent) => {
    pointer = event.pointerType
  }
  const onStart = (event: TouchEvent) => {
    onEnd()
    const touch = single(event)
    if (!touch || !isFinger(pointer) || isStylus(touch) || fullscreen.hides) return
    const { clientX: x, clientY: y } = touch
    const atEdge = both.some((one) => one.there && fromEdge(x, one.sign) <= edge)
    if (ownsGesture(document.elementFromPoint(x, y), host, atEdge)) return
    const out = rightDrawer.panel ? rightDrawer : drawer.panel ? drawer : null
    const reached = (one: Drawer) => opensDrawer(fromEdge(x, one.sign), edge, viewport.device === 'phone')
    const could = out ? [out] : both.filter((one) => one.there && reached(one))
    if (!could.length) return
    for (const one of could) {
      one.width = one === out ? one.measure(host) : one.remembered()
      one.held = true
    }
    hand = { kind: 'waits', x, y, at: event.timeStamp, could }
  }
  const takes = (one: Drawer): number => {
    for (const other of both) if (other !== one) other.held = false
    if (one.panel) return one.width
    one.open()
    if (!one.width) {
      flushSync()
      one.width = one.measure(host)
    }
    return 0
  }
  const onMove = (event: TouchEvent) => {
    const touch = single(event)
    if (hand.kind === 'away' || !touch) return
    const x = touch.clientX
    if (hand.kind === 'waits') {
      const along = x - hand.x
      const down = touch.clientY - hand.y
      const claims = claimsGesture(along, down)
      const one = hand.could.find((could) => could.panel !== null || could.sign === Math.sign(along))
      if (isThumbCarrying() || Math.abs(down) > CLAIM || (claims && !one)) {
        letGo()
        return
      }
      if (!claims || !one) return
      hand = { kind: 'drags', drawer: one, from: hand.x, base: takes(one), x: hand.x, at: hand.at, velocity: 0 }
    }
    const { drawer: one, from, base } = hand
    if (!one.width) return
    const elapsed = event.timeStamp - hand.at
    const velocity = elapsed > 0 ? ((x - hand.x) / elapsed) * one.sign : hand.velocity
    hand = { ...hand, x, at: event.timeStamp, velocity }
    one.at = Math.max(0, Math.min(one.width, base + (x - from) * one.sign))
    event.preventDefault()
  }
  const onEnd = () => {
    const was = hand
    letGo()
    if (was.kind !== 'drags') return
    const { drawer: one, velocity } = was
    const at = one.at ?? 0
    const settled = settleOpen(at, one.width, velocity)
    const remaining = Math.abs(at - (settled ? one.width : 0))
    one.settle = dur(Math.round(SETTLE_MIN + (SETTLE_MAX - SETTLE_MIN) * (one.width ? remaining / one.width : 0)))
    one.at = null
    if (settled === (one.panel !== null)) return
    if (settled) one.open()
    else one.close()
  }
  host.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true })
  host.addEventListener('touchstart', onStart, { passive: true })
  host.addEventListener('touchmove', onMove, { passive: false })
  host.addEventListener('touchend', onEnd)
  host.addEventListener('touchcancel', onEnd)
  return () => {
    host.removeEventListener('pointerdown', onPointerDown, { capture: true })
    host.removeEventListener('touchstart', onStart)
    host.removeEventListener('touchmove', onMove)
    host.removeEventListener('touchend', onEnd)
    host.removeEventListener('touchcancel', onEnd)
  }
}
function edgeWidth(): number {
  const width = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--swipe-edge'))
  return Number.isFinite(width) ? width : Number.POSITIVE_INFINITY
}
function isStylus(touch: Touch): boolean {
  return (touch as Touch & { touchType?: string }).touchType === 'stylus'
}
