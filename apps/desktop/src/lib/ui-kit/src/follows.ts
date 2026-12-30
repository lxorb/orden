import { hear, together } from './hear'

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
  unheard: () => void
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
    was.unheard()
    follow.over?.()
    return was
  }
  const cancelled = () => forget()?.run?.undone()
  const ended = (event: TouchEvent) => {
    if (own(event)) return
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
    const lost = (next: TouchEvent) => {
      if (on !== node && !node.contains(on as Node)) moved(next)
    }
    const unheard = hear(on, { touchend: ended, touchcancel: cancelled, touchmove: lost })
    finger = { unheard, id: touch.identifier, from, last, speed: { x: 0, y: 0 }, claim, run: null }
  }
  const moved = (event: TouchEvent) => {
    const held = finger
    const touch = own(event)
    if (!held || !touch) return
    if (event.defaultPrevented) {
      cancelled()
      return
    }
    const { from, last, claim } = held
    const now = { x: touch.clientX, y: touch.clientY, at: event.timeStamp }
    const elapsed = now.at - last.at
    if (elapsed > 0) held.speed = { x: (now.x - last.x) / elapsed, y: (now.y - last.y) / elapsed }
    held.last = now
    const [dx, dy] = [now.x - from.x, now.y - from.y]
    const run = held.run ?? claim(dx, dy)
    if (run === 'leaves') forget()
    if (run === 'leaves' || run === 'waits' || finger !== held) return
    held.run = run
    run.move(dx, dy)
    if (!follow.passive) event.preventDefault()
  }
  const unheard = together(
    hear(node, { touchstart: started }, { passive: true }),
    hear(node, { touchmove: moved }, { passive: !!follow.passive }),
  )
  return {
    forget,
    destroy: () => {
      unheard()
      cancelled()
    },
  }
}
