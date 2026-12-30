import { hear } from './hear'

let inApp = 0
let away = Number.NEGATIVE_INFINITY
let at: { x: number; y: number } | null = null
let rests = false
const gone = (when: number) => (away = Math.max(away, when))
function moved(event: PointerEvent): void {
  if (!event.isTrusted) return
  const last = away >= inApp ? null : at
  at = { x: event.screenX, y: event.screenY }
  inApp = Math.max(inApp, event.timeStamp)
  const still = last === null || (last.x === at.x && last.y === at.y)
  rests = still && event.pointerType === 'mouse' && event.buttons === 0
  if (rests) event.stopPropagation()
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function')
  hear(
    document,
    {
      pointermove: moved,
      mousemove: (event) => event.isTrusted && rests && event.stopPropagation(),
      pointerout: (event) => event.isTrusted && event.relatedTarget === null && gone(event.timeStamp),
    },
    { capture: true, passive: true },
  )
export const POINTING = 'data-pointing'
export function pointing(): boolean {
  return typeof document !== 'undefined' && document.documentElement.hasAttribute(POINTING)
}
export function pointerToPage(since: number): boolean {
  return gone(performance.now() - Math.max(0, since)) >= inApp
}
export function pointerOn(node: Element): boolean {
  return inApp > away && node.matches(':hover')
}
