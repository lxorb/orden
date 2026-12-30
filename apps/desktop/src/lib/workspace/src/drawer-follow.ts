import { flushSync } from 'svelte'
import { fromEdge, opensDrawer } from './swipe'
import { dur } from '../../platform/src/api'
import { follows, fullscreen, goesOver, settleMs, viewport } from '../../ui-kit/src/api'
import { keepsSwipe } from '../../ui-kit/src/late'
import { CLAIM, claimsGesture, drawer, isFinger, rightDrawer } from './drawer.svelte'

type Drawer = typeof drawer
const both = [drawer, rightDrawer]
export function followDrawers(host: HTMLElement): () => void {
  let pointer = 'touch'
  const edge = edgeWidth()
  const closing = (x: number) => both.find((one) => !one.panel && fromEdge(x, one.sign) < one.drawn(host)) ?? null
  const onPointerDown = (event: PointerEvent) => {
    pointer = event.pointerType
    if (pointer === 'touch' && closing(event.clientX)) event.stopPropagation()
  }
  const lift = (one: Drawer) => {
    const was = one.panel !== null
    const base = one.drawn(host)
    for (const other of both) if (other !== one) other.held = false
    if (!was) one.open()
    if (!one.width) {
      flushSync()
      one.width = one.measure(host)
    }
    const settle = (opens: boolean, speed = 0) => {
      const at = one.at ?? 0
      const left = opens ? one.width - at : at
      one.settle = (left && dur(settleMs(left, one.width, opens ? speed : -speed))) || null
      one.at = null
      if (opens === (one.panel !== null)) return
      if (opens) one.open()
      else one.close()
    }
    return {
      move(dx: number) {
        if (one.width) one.at = Math.max(0, Math.min(one.width, base + dx * one.sign))
      },
      drop({ x }: { x: number }) {
        const speed = x * one.sign
        settle(goesOver(one.at ?? 0, one.width, speed), speed)
      },
      undone: () => settle(was),
    }
  }
  host.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true })
  const finger = follows(host, {
    takes(_event, touch) {
      if (!isFinger(pointer) || isStylus(touch) || fullscreen.hides) return null
      const { clientX: x, clientY: y } = touch
      const going = closing(x)
      const out = rightDrawer.panel ? rightDrawer : drawer.panel ? drawer : going
      const atEdge = !out && both.some((one) => one.there && fromEdge(x, one.sign) <= edge)
      if (!going && keepsSwipe(document.elementFromPoint(x, y), host, atEdge)) return null
      const reached = (one: Drawer) => opensDrawer(fromEdge(x, one.sign), edge, viewport.device === 'phone')
      const could = out ? [out] : both.filter((one) => one.there && reached(one))
      if (!could.length) return null
      for (const one of could) {
        one.width = one === out ? one.measure(host) : one.remembered()
        one.held = true
      }
      return (dx, dy) => {
        if (Math.abs(dy) > CLAIM) return 'leaves'
        if (!claimsGesture(dx, dy)) return 'waits'
        const one = could.find((each) => each === out || each.sign === Math.sign(dx))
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
