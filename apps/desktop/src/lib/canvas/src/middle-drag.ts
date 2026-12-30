import { SLOP } from '../../plane/src/api'
import { pressesLink } from './card-links'

export function middleDrag(node: HTMLElement) {
  let from: { x: number; y: number } | null = null
  let taken = false
  const down = (event: PointerEvent) => {
    from = event.button === 1 ? { x: event.clientX, y: event.clientY } : null
    taken = pressesLink(event)
  }
  const move = (event: PointerEvent) => {
    if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > SLOP) taken = true
  }
  const up = (event: MouseEvent) => {
    if (event.button === 1 && taken) event.preventDefault()
    from = null
  }
  node.addEventListener('pointerdown', down, true)
  node.addEventListener('pointermove', move)
  node.addEventListener('mouseup', up)
  return {
    destroy() {
      node.removeEventListener('pointerdown', down, true)
      node.removeEventListener('pointermove', move)
      node.removeEventListener('mouseup', up)
    },
  }
}
