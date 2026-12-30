const LINE = 40
const PAGE = 800
export interface Turned {
  deltaX?: number
  deltaY: number
  deltaMode?: number
}
export function wheelPixels(turn: Turned, page = PAGE): { x: number; y: number } {
  const unit = turn.deltaMode === 1 ? LINE : turn.deltaMode === 2 ? page : 1
  return { x: (turn.deltaX ?? 0) * unit, y: turn.deltaY * unit }
}
