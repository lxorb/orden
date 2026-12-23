import { dur } from '../../platform/src/api'

export const PUSH_MS = 210
export const UNDER_SHIFT = 0.25
const SETTLE_MIN = 200
const SETTLE_MAX = 380
const FLICK = 0.5
const CLAIM = 10
export function bezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const along = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3
  const slope = (a: number, b: number, t: number) =>
    3 * a * (1 - t) ** 2 + 6 * (b - a) * t * (1 - t) + 3 * (1 - b) * t * t
  return (x) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let t = x
    for (let step = 0; step < 8; step++) {
      const off = along(x1, x2, t) - x
      const steep = slope(x1, x2, t)
      if (Math.abs(off) < 1e-6 || !steep) break
      t = Math.min(1, Math.max(0, t - off / steep))
    }
    return along(y1, y2, t)
  }
}
export const easeOut = bezier(0.22, 1, 0.36, 1)
export function pushed(node: Element, { ms = PUSH_MS }: { ms?: number } = {}) {
  const side = getComputedStyle(node).direction === 'rtl' ? -1 : 1
  return {
    duration: dur(ms),
    easing: easeOut,
    css: (_t: number, u: number) => `transform: translateX(${u * 100 * side}%)`,
  }
}
export function goesBack(offset: number, width: number, velocity: number): boolean {
  if (Math.abs(velocity) >= FLICK) return velocity > 0
  return offset >= width / 2
}
export function settleMs(offset: number, width: number, back: boolean): number {
  const left = Math.abs((back ? width : 0) - offset)
  return Math.round(SETTLE_MIN + (SETTLE_MAX - SETTLE_MIN) * (width ? left / width : 0))
}
export function claims(across: number, down: number): 'swipe' | 'scroll' | null {
  if (Math.abs(down) > CLAIM && Math.abs(down) > Math.abs(across)) return 'scroll'
  if (across > CLAIM && across > Math.abs(down)) return 'swipe'
  return null
}
export function keepsTouch(from: Element | null, stop: Element, atEdge = false): boolean {
  for (let node = from; node && node !== stop; node = node.parentElement) {
    if (node.hasAttribute('data-turns-pages') && !atEdge) return true
    const style = getComputedStyle(node)
    const actions = style.touchAction.split(' ')
    const free = actions.some((one) => one === 'auto' || one === 'manipulation')
    const across = actions.some((one) => one.startsWith('pan-') && one !== 'pan-y')
    if (!free && !across && (!atEdge || !actions.includes('pan-y'))) return true
    if (node.scrollWidth <= node.clientWidth + 1) continue
    if (style.overflowX === 'auto' || style.overflowX === 'scroll') return true
  }
  return false
}
