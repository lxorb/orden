interface Point {
  x: number
  y: number
}
interface Followed {
  move: (dx: number, dy: number) => void
  drop: (speed: Point) => void
  undone: () => void
}
export interface Follow {
  takes: (event: TouchEvent, touch: Touch) => boolean
  claims: (dx: number, dy: number) => boolean | null
  begin: (event: TouchEvent) => Followed
  passive?: boolean
}
interface Finger {
  id: number
  from: Point
  last: Point & { at: number }
  speed: Point
  run: Followed | null
}
export function follows(node: HTMLElement, follow: Follow) {
  let finger: Finger | null = null
  const own = (event: TouchEvent) => Array.from(event.touches).find((one) => one.identifier === finger?.id)
  const end = (dropped: boolean) => {
    const was = finger
    finger = null
    if (dropped) was?.run?.drop(was.speed)
    else was?.run?.undone()
  }
  const started = (event: TouchEvent) => {
    end(false)
    const [touch, second] = Array.from(event.touches)
    if (!touch || second || !follow.takes(event, touch)) return
    const from = { x: touch.clientX, y: touch.clientY }
    const last = { ...from, at: event.timeStamp }
    finger = { id: touch.identifier, from, last, speed: { x: 0, y: 0 }, run: null }
  }
  const moved = (event: TouchEvent) => {
    const touch = own(event)
    if (!finger || !touch) return
    const { from, last } = finger
    const now = { x: touch.clientX, y: touch.clientY, at: event.timeStamp }
    const elapsed = now.at - last.at
    if (elapsed > 0) finger.speed = { x: (now.x - last.x) / elapsed, y: (now.y - last.y) / elapsed }
    finger.last = now
    const [dx, dy] = [now.x - from.x, now.y - from.y]
    const claimed = finger.run ? true : follow.claims(dx, dy)
    if (claimed === false) finger = null
    if (!finger || !claimed) return
    finger.run ??= follow.begin(event)
    finger.run.move(dx, dy)
    if (!follow.passive) event.preventDefault()
  }
  const ended = (event: TouchEvent) => {
    if (!own(event)) end(true)
  }
  const cancelled = () => end(false)
  node.addEventListener('touchstart', started, { passive: true })
  node.addEventListener('touchmove', moved, { passive: !!follow.passive })
  node.addEventListener('touchend', ended)
  node.addEventListener('touchcancel', cancelled)
  return {
    destroy: () => {
      node.removeEventListener('touchstart', started)
      node.removeEventListener('touchmove', moved)
      node.removeEventListener('touchend', ended)
      node.removeEventListener('touchcancel', cancelled)
      end(false)
    },
  }
}
