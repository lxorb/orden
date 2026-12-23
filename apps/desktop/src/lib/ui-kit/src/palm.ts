const NEAR = 500
const STILL = 10_000
const FAR = 96
export interface Glass {
  host: HTMLElement
  paper: HTMLElement
  hold: () => () => void
  drop: () => void
}
interface Paper extends Glass {
  landed: Map<number, { x: number; y: number; target: Node }>
  before: { back: () => void; until: number } | null
}
const papers = new Set<Paper>()
const palms = new Set<number>()
let pen = { down: false, at: -Infinity }
let byPalm = false
export const penDown = (): boolean => pen.down
function undo(paper: Paper, at: number) {
  if (paper.before && at < paper.before.until) paper.before.back()
  paper.before = null
}
function penned({ type, buttons, timeStamp }: PointerEvent) {
  pen = { down: type === 'pointerdown' || (pen.down && buttons !== 0), at: timeStamp }
  for (const paper of papers) {
    if (!paper.landed.size) continue
    const resting = [...paper.landed]
    paper.landed.clear()
    for (const [pointerId, { target }] of resting) {
      target.dispatchEvent(new Event('touchcancel', { bubbles: true }))
      paper.host.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch', pointerId }))
      palms.add(pointerId)
    }
    paper.drop()
    undo(paper, timeStamp)
  }
}
function lands({ pointerId, isPrimary, target, clientX: x, clientY: y, timeStamp }: PointerEvent) {
  palms.delete(pointerId)
  const near = timeStamp - pen.at < (pen.down ? STILL : NEAR)
  for (const paper of papers) {
    if (isPrimary) paper.landed.clear()
    if (!(target instanceof Node && (target === paper.host || paper.paper.contains(target)))) paper.before = null
    else if (near) byPalm = true
    else {
      if (!paper.landed.size) paper.before = { back: paper.hold(), until: timeStamp + STILL }
      paper.landed.set(pointerId, { x, y, target })
    }
  }
  if (byPalm) palms.add(pointerId)
}
function touched({ type, pointerId, clientX, clientY, timeStamp }: PointerEvent) {
  for (const paper of papers) {
    const from = paper.landed.get(pointerId)
    if (!from) continue
    if (type === 'pointermove' && Math.hypot(clientX - from.x, clientY - from.y) > FAR) paper.landed.clear()
    if (type === 'pointerup') paper.landed.delete(pointerId)
    if (type === 'pointercancel') {
      paper.landed.clear()
      undo(paper, timeStamp)
    }
  }
}
function heard(event: PointerEvent) {
  if (event.type === 'pointerdown') byPalm = false
  if (event.pointerType === 'pen') penned(event)
  if (event.pointerType === 'touch') {
    if (event.type === 'pointerdown') lands(event)
    touched(event)
  }
  const palm = event.pointerType === 'touch' ? palms.has(event.pointerId) : event.type === 'dblclick' && byPalm
  if (!palm) return
  event.stopImmediatePropagation()
  event.preventDefault()
}
export function judgeTouches(): () => void {
  const over = new AbortController()
  const first = { capture: true, signal: over.signal }
  const types = [
    'pointerdown',
    'pointermove',
    'pointerup',
    'pointercancel',
    'click',
    'dblclick',
    'contextmenu',
  ] as const
  for (const type of types) window.addEventListener(type, (event) => heard(event as PointerEvent), first)
  window.addEventListener('touchstart', (event) => byPalm && event.stopImmediatePropagation(), {
    ...first,
    passive: true,
  })
  return () => over.abort()
}
export function withoutPalms(glass: Glass): () => void {
  const paper: Paper = { ...glass, landed: new Map(), before: null }
  papers.add(paper)
  return () => papers.delete(paper)
}
