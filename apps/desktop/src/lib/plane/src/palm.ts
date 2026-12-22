const NEAR = 500
const STILL = 10_000
const FAR = 96
interface Landed {
  x: number
  y: number
  target: Node
}
export interface Glass<View> {
  host: HTMLElement
  paper: HTMLElement
  view: () => View
  back: (to: View) => void
  drop: () => void
}
export function withoutPalms<View>({ host, paper, view, back, drop }: Glass<View>): () => void {
  const palms = new Set<number>()
  const landed = new Map<number, Landed>()
  let before: { view: View; until: number } | null = null
  let last = false
  let pen = { down: false, at: -Infinity }
  function undo(at: number) {
    if (before && at < before.until) back(before.view)
    before = null
  }
  function penned({ type, buttons, timeStamp }: PointerEvent) {
    pen = { down: type === 'pointerdown' || (pen.down && buttons !== 0), at: timeStamp }
    if (!landed.size) return
    const resting = [...landed]
    landed.clear()
    for (const [pointerId, { target }] of resting) {
      target.dispatchEvent(new Event('touchcancel', { bubbles: true }))
      host.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch', pointerId }))
      palms.add(pointerId)
    }
    drop()
    undo(timeStamp)
  }
  function lands({ pointerId, isPrimary, target, clientX: x, clientY: y, timeStamp }: PointerEvent) {
    palms.delete(pointerId)
    if (isPrimary) landed.clear()
    const ours = target instanceof Node && (target === host || paper.contains(target))
    if (!ours) before = null
    last = ours && timeStamp - pen.at < (pen.down ? STILL : NEAR)
    if (last) palms.add(pointerId)
    if (last || !ours) return
    if (!landed.size) before = { view: view(), until: timeStamp + STILL }
    landed.set(pointerId, { x, y, target })
  }
  function touched({ type, pointerId, clientX, clientY, timeStamp }: PointerEvent) {
    const from = landed.get(pointerId)
    if (!from) return
    if (type === 'pointermove' && Math.hypot(clientX - from.x, clientY - from.y) > FAR) landed.clear()
    if (type === 'pointerup') landed.delete(pointerId)
    if (type === 'pointercancel') {
      landed.clear()
      undo(timeStamp)
    }
  }
  function heard(event: PointerEvent) {
    if (event.pointerType === 'pen') penned(event)
    if (event.pointerType !== 'touch') return
    if (event.type === 'pointerdown') lands(event)
    touched(event)
    if (!palms.has(event.pointerId)) return
    event.stopPropagation()
    event.preventDefault()
  }
  const over = new AbortController()
  const first = { capture: true, signal: over.signal }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click'] as const) {
    window.addEventListener(type, heard, first)
  }
  window.addEventListener('touchstart', (event) => last && event.stopPropagation(), { ...first, passive: true })
  return () => over.abort()
}
