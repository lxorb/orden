interface Point {
  x: number
  y: number
}
interface Swipe {
  move: (dx: number, dy: number) => void
  drop: (speed: Point) => void
  undone: () => void
}
type Claim = (dx: number, dy: number) => Swipe | 'leaves' | 'waits'
interface Follow {
  takes: (event: TouchEvent, touch: Touch) => Claim | null
  over?: () => void
  passive?: boolean
}
interface Finger {
  on: EventTarget
  id: number
  from: Point
  last: Point & { at: number }
  speed: Point
  claim: Claim
  run: Swipe | null
}
export function follows(node: HTMLElement, follow: Follow) {
  let finger: Finger | null = null
  const own = (event: TouchEvent) => Array.from(event.touches).find((one) => one.identifier === finger?.id)
  const forget = () => {
    const was = finger
    if (!was) return null
    finger = null
    was.on.removeEventListener('touchend', ended)
    was.on.removeEventListener('touchcancel', cancelled)
    follow.over?.()
    return was
  }
  const cancelled = () => forget()?.run?.undone()
  const ended = (event: Event) => {
    if (own(event as TouchEvent)) return
    const was = forget()
    was?.run?.drop(was.speed)
  }
  const started = (event: TouchEvent) => {
    cancelled()
    const [touch, second] = Array.from(event.touches)
    const claim = touch && !second && follow.takes(event, touch)
    if (!claim) return
    const from = { x: touch.clientX, y: touch.clientY }
    const last = { ...from, at: event.timeStamp }
    const on = event.target ?? node
    finger = { on, id: touch.identifier, from, last, speed: { x: 0, y: 0 }, claim, run: null }
    on.addEventListener('touchend', ended)
    on.addEventListener('touchcancel', cancelled)
  }
  const moved = (event: TouchEvent) => {
    const touch = own(event)
    if (!finger || !touch) return
    const { from, last, claim } = finger
    const now = { x: touch.clientX, y: touch.clientY, at: event.timeStamp }
    const elapsed = now.at - last.at
    if (elapsed > 0) finger.speed = { x: (now.x - last.x) / elapsed, y: (now.y - last.y) / elapsed }
    finger.last = now
    const [dx, dy] = [now.x - from.x, now.y - from.y]
    const run = finger.run ?? claim(dx, dy)
    if (run === 'leaves') forget()
    if (run === 'leaves' || run === 'waits') return
    finger.run = run
    run.move(dx, dy)
    if (!follow.passive) event.preventDefault()
  }
  node.addEventListener('touchstart', started, { passive: true })
  node.addEventListener('touchmove', moved, { passive: !!follow.passive })
  return {
    forget,
    destroy: () => {
      node.removeEventListener('touchstart', started)
      node.removeEventListener('touchmove', moved)
      cancelled()
    },
  }
}
