import { viewport } from './viewport.svelte'

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}
export interface Size {
  width: number
  height: number
}
const MARGIN = 8
export function popupRoom(): Box {
  const style = getComputedStyle(document.documentElement)
  const inset = (edge: keyof Box) => parseFloat(style.getPropertyValue(`--inset-${edge}`)) || 0
  return {
    left: inset('left') + MARGIN,
    top: inset('top') + MARGIN,
    right: window.innerWidth - inset('right') - MARGIN,
    bottom: window.innerHeight - Math.max(inset('bottom'), viewport.keyboard) - MARGIN,
  }
}
export function keptIn(room: Box, x: number, y: number, { width, height }: Size): { x: number; y: number } {
  return {
    x: Math.max(room.left, Math.min(x, room.right - width)),
    y: Math.max(room.top, Math.min(y, room.bottom - height)),
  }
}
