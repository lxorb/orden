import { hear, together } from './hear'

const HOLD = 500
const SLOP = 10
const taken = new WeakSet<TouchEvent>()
export function longPress(node: HTMLElement, show: (event: MouseEvent) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let start = { clientX: 0, clientY: 0 }
  let fired = false
  let unfollow: (() => void) | null = null
  const cancel = () => clearTimeout(timer)
  const over = () => {
    cancel()
    unfollow?.()
    unfollow = null
  }
  const onEnd = (event: TouchEvent) => {
    over()
    if (!fired) return
    fired = false
    if (event.cancelable) event.preventDefault()
  }
  const onMove = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (!touch) return
    const far = Math.max(Math.abs(touch.clientX - start.clientX), Math.abs(touch.clientY - start.clientY))
    if (far > SLOP) cancel()
  }
  const onStart = (event: TouchEvent) => {
    cancel()
    if (taken.has(event)) return
    taken.add(event)
    const [touch, second] = Array.from(event.touches)
    if (!touch || second) return
    start = { clientX: touch.clientX, clientY: touch.clientY }
    fired = false
    const pressed = event.target
    unfollow?.()
    unfollow = together(
      hear(pressed ?? node, { touchmove: onMove }, { passive: true }),
      hear(pressed ?? node, { touchend: onEnd, touchcancel: over }),
    )
    timer = setTimeout(() => {
      if (!node.dispatchEvent(new CustomEvent('longpress', { bubbles: true, cancelable: true }))) return
      fired = true
      const held = new MouseEvent('contextmenu', { ...start, bubbles: true, cancelable: true })
      Object.defineProperty(held, 'target', { value: pressed })
      Object.defineProperty(held, 'currentTarget', { value: node })
      show(held)
    }, HOLD)
  }
  const unheard = hear(node, { touchstart: onStart }, { passive: true })
  return {
    update(next: (event: MouseEvent) => void) {
      show = next
    },
    destroy() {
      over()
      unheard()
    },
  }
}
