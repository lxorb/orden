import { flushSync } from 'svelte'
import { fromEdge, opensDrawer, ownsGesture, SETTLE_MAX, SETTLE_MIN, settleOpen } from './swipe'
import { dur } from '../../platform/src/api'
import { follows, isThumbCarrying, viewport, fullscreen } from '../../ui-kit/src/api'
import { CLAIM, claimsGesture, drawer, isFinger, rightDrawer } from './drawer.svelte'

type Drawer = typeof drawer
const both = [drawer, rightDrawer]
export function followDrawers(host: HTMLElement): () => void {
  let pointer = 'touch'
  const edge = edgeWidth()
  const onPointerDown = (event: PointerEvent) => {
    pointer = event.pointerType
  }
  const lift = (one: Drawer) => {
    const was = one.panel !== null
    for (const other of both) if (other !== one) other.held = false
    if (!was) one.open()
    if (!one.width) {
      flushSync()
      one.width = one.measure(host)
    }
    const base = was ? one.width : 0
    const settle = (opens: boolean) => {
      const left = Math.abs((one.at ?? 0) - (opens ? one.width : 0))
      one.settle = dur(Math.round(SETTLE_MIN + (SETTLE_MAX - SETTLE_MIN) * (one.width ? left / one.width : 0)))
      one.at = null
      if (opens === (one.panel !== null)) return
      if (opens) one.open()
      else one.close()
    }
    return {
      move(dx: number) {
        if (one.width) one.at = Math.max(0, Math.min(one.width, base + dx * one.sign))
      },
      drop: (speed: { x: number }) => settle(settleOpen(one.at ?? 0, one.width, speed.x * one.sign)),
      undone: () => settle(was),
    }
  }
  host.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true })
  const finger = follows(host, {
    takes(_event, touch) {
      if (!isFinger(pointer) || isStylus(touch) || fullscreen.hides) return null
      const { clientX: x, clientY: y } = touch
      const atEdge = both.some((one) => one.there && fromEdge(x, one.sign) <= edge)
      if (ownsGesture(document.elementFromPoint(x, y), host, atEdge)) return null
      const out = rightDrawer.panel ? rightDrawer : drawer.panel ? drawer : null
      const reached = (one: Drawer) => opensDrawer(fromEdge(x, one.sign), edge, viewport.device === 'phone')
      const could = out ? [out] : both.filter((one) => one.there && reached(one))
      if (!could.length) return null
      for (const one of could) {
        one.width = one === out ? one.measure(host) : one.remembered()
        one.held = true
      }
      return (dx, dy) => {
        if (isThumbCarrying() || Math.abs(dy) > CLAIM) return 'leaves'
        if (!claimsGesture(dx, dy)) return 'waits'
        const one = could.find((each) => each.panel !== null || each.sign === Math.sign(dx))
        return one ? lift(one) : 'leaves'
      }
    },
    over() {
      for (const one of both) one.held = false
    },
  })
  return () => {
    host.removeEventListener('pointerdown', onPointerDown, { capture: true })
    finger.destroy()
  }
}
function edgeWidth(): number {
  const width = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--swipe-edge'))
  return Number.isFinite(width) ? width : Number.POSITIVE_INFINITY
}
function isStylus(touch: Touch): boolean {
  return (touch as Touch & { touchType?: string }).touchType === 'stylus'
}
