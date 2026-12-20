const HOLD = 500
const SLOP = 10
export function longPress(node: HTMLElement, show: (event: MouseEvent) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let startX = 0
  let startY = 0
  let fired = false
  let followed: EventTarget | null = null
  const cancel = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const unfollow = () => {
    followed?.removeEventListener('touchmove', onMove as EventListener)
    followed?.removeEventListener('touchend', onEnd as EventListener)
    followed?.removeEventListener('touchcancel', onCancel)
    followed = null
  }
  const follow = (pressed: EventTarget) => {
    unfollow()
    followed = pressed
    pressed.addEventListener('touchmove', onMove as EventListener, { passive: true })
    pressed.addEventListener('touchend', onEnd as EventListener)
    pressed.addEventListener('touchcancel', onCancel)
  }
  const onCancel = () => {
    cancel()
    unfollow()
  }
  const onEnd = (event: TouchEvent) => {
    onCancel()
    if (!fired) return
    fired = false
    if (event.cancelable) event.preventDefault()
  }
  const onStart = (event: TouchEvent) => {
    cancel()
    const touch = event.touches.length === 1 ? event.touches[0] : undefined
    if (!touch) return
    startX = touch.clientX
    startY = touch.clientY
    fired = false
    const pressed = event.target
    follow(pressed ?? node)
    timer = setTimeout(() => {
      timer = undefined
      fired = true
      node.dispatchEvent(new CustomEvent('longpress', { bubbles: true }))
      const held = new MouseEvent('contextmenu', {
        clientX: startX,
        clientY: startY,
        bubbles: true,
        cancelable: true,
      })
      Object.defineProperty(held, 'target', { value: pressed })
      Object.defineProperty(held, 'currentTarget', { value: node })
      show(held)
    }, HOLD)
  }
  const onMove = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (!touch) return
    if (Math.abs(touch.clientX - startX) > SLOP || Math.abs(touch.clientY - startY) > SLOP) {
      cancel()
    }
  }
  node.addEventListener('touchstart', onStart, { passive: true })
  node.addEventListener('orden-took-over', cancel)
  return {
    update(next: (event: MouseEvent) => void) {
      show = next
    },
    destroy() {
      onCancel()
      node.removeEventListener('touchstart', onStart)
      node.removeEventListener('orden-took-over', cancel)
    },
  }
}
