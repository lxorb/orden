import { isNumber, isRecord, isString } from '../../platform/src/api'
import type { Rect } from './pages.svelte'

const share = (one: unknown): one is number => isNumber(one) && one >= 0 && one <= 1
export function pointedAt(
  said: unknown,
  placed: (tab: string) => Rect | null,
): { clientX: number; clientY: number } | null {
  if (!isRecord(said) || !isString(said.tab) || !share(said.x) || !share(said.y)) return null
  const box = placed(said.tab)
  return box && { clientX: box.x + said.x * box.width, clientY: box.y + said.y * box.height }
}
let over: Element | null = null
export function watchOver(): void {
  const host = globalThis.window as Window | undefined
  if (typeof host?.addEventListener !== 'function') return
  host.addEventListener('pointerover', (event) => (over = event.target instanceof Element ? event.target : null), {
    capture: true,
    passive: true,
  })
}
function leftFor(under: Element | Window, at: { clientX: number; clientY: number }): void {
  const from = over
  over = null
  const inside = (one: Element) => under instanceof Node && one.contains(under)
  if (!from || inside(from)) return
  const init = { ...at, relatedTarget: under instanceof Element ? under : null }
  from.dispatchEvent(new PointerEvent('pointerout', { ...init, pointerType: 'mouse', bubbles: true, composed: true }))
  from.dispatchEvent(new MouseEvent('mouseout', { ...init, bubbles: true, composed: true }))
  for (let one: Element | null = from; one && !inside(one); one = one.parentElement) {
    one.dispatchEvent(new PointerEvent('pointerleave', { ...init, pointerType: 'mouse' }))
    one.dispatchEvent(new MouseEvent('mouseleave', init))
  }
}
export function pointerMoved(said: unknown, placed: (tab: string) => Rect | null): void {
  const at = pointedAt(said, placed)
  if (!at) return
  const under = document.elementFromPoint(at.clientX, at.clientY) ?? window
  leftFor(under, at)
  under.dispatchEvent(new PointerEvent('pointermove', { ...at, pointerType: 'mouse', bubbles: true, composed: true }))
}
