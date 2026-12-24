import { restingOf } from './bubble'
import type { Box } from './layout'
import { boundsOf } from './outline'

export interface Cell {
  key: string
  box: Box
}
export const REACH = 72
const HOLD = 24
function from(box: Box, x: number, y: number): number {
  const dx = Math.max(box.x - x, x - (box.x + box.w))
  const dy = Math.max(box.y - y, y - (box.y + box.h))
  return dx <= 0 && dy <= 0 ? Math.max(dx, dy) : Math.hypot(Math.max(dx, 0), Math.max(dy, 0))
}
export function cellAt(cells: readonly Cell[], now: string, x: number, y: number, zoom = 1): string {
  let best = now
  let nearest = Infinity
  for (const { key, box } of cells) {
    if (from(boundsOf(restingOf([box])), x, y) > REACH / zoom) continue
    const far = from(box, x, y)
    const counted = far <= 0 ? (key === now ? -Infinity : far - 1e9) : far - (key === now ? HOLD / zoom : 0)
    if (counted < nearest) {
      best = key
      nearest = counted
    }
  }
  return best
}
