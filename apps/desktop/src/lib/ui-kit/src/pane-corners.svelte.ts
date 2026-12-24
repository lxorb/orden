import type { Snippet } from 'svelte'

class PaneCorners {
  draw = $state.raw<Snippet | null>(null)
}
export const paneCorners = new PaneCorners()
export function frameOf(element: HTMLElement | null | undefined) {
  const whole = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
  const { left, top, width, height } = element?.offsetParent?.getBoundingClientRect() ?? whole
  return { left, top, width, height }
}
