import { wheelPixels } from '../../ui-kit/src/api'

export function revealed(at: number, page: number, length: number, start: number, end: number): number {
  const nearest = start < at ? start : end > at + page ? end - page : at
  return Math.min(Math.max(nearest, 0), Math.max(length - page, 0))
}
export const side = (at: number, page: number, x: number): number => (x < at ? -1 : x > at + page ? 1 : 0)
export interface Turn {
  deltaX: number
  deltaY: number
  deltaMode: number
  ctrlKey: boolean
}
export function wheelAlong(turn: Turn, page: number): number {
  if (turn.ctrlKey || Math.abs(turn.deltaX) >= Math.abs(turn.deltaY)) return 0
  return wheelPixels(turn, page).y
}
