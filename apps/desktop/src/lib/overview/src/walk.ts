import type { Box } from './layout'

export type Way = readonly [number, number]
const WAYS: Record<string, Way> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
export const wayOf = (key: string): Way | null => WAYS[key] ?? null
export function walk(boxes: readonly Box[], from: number, [x, y]: Way): number {
  const here = boxes[from]
  if (!here) return boxes.length ? 0 : -1
  let best = from
  let least = Infinity
  boxes.forEach((box, index) => {
    const dx = box.x + box.w / 2 - (here.x + here.w / 2)
    const dy = box.y + box.h / 2 - (here.y + here.h / 2)
    const along = dx * x + dy * y
    const cost = along + Math.abs(dx * y + dy * x) * 2
    if (along <= 1 || cost >= least) return
    best = index
    least = cost
  })
  return best
}
