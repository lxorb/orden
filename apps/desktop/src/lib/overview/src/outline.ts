import type { Box } from './layout'

export type Outline = Float64Array
export const N = 120
export const TAU = 2 * Math.PI
export const WAYS = Array.from({ length: N }, (_, i) => [Math.cos((i / N) * TAU), Math.sin((i / N) * TAU)] as const)
export const at = (o: Outline, i: number): number => o[((i % N) + N) % N] ?? 0
export function outlined(far: (x: number, y: number, i: number) => number): Outline {
  const out = new Float64Array(N)
  WAYS.forEach(([x, y], i) => (out[i] = far(x, y, i)))
  return out
}
export const boxOutline = (box: Box): Outline =>
  outlined((x, y) => Math.max(box.x * x, (box.x + box.w) * x) + Math.max(box.y * y, (box.y + box.h) * y))
export function joined(all: readonly Outline[]): Outline {
  const out = new Float64Array(N).fill(-Infinity)
  for (const one of all) one.forEach((far, i) => (out[i] = Math.max(at(out, i), far)))
  return out
}
export const moved = (o: Outline, dx: number, dy: number): Outline => outlined((x, y, i) => at(o, i) + dx * x + dy * y)
export function gapOf(a: Outline, b: Outline): number {
  let widest = -Infinity
  for (let i = 0; i < N; i++) widest = Math.max(widest, -at(b, i + N / 2) - at(a, i))
  return widest
}
export function boundsOf(o: Outline): Box {
  const [left, top] = [-at(o, N / 2), -at(o, (3 * N) / 4)]
  return { x: left, y: top, w: at(o, 0) - left, h: at(o, N / 4) - top }
}
export function middleOf(o: Outline): { x: number; y: number } {
  const box = boundsOf(o)
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 }
}
export const holds = (o: Outline, px: number, py: number): boolean =>
  WAYS.every(([x, y], i) => px * x + py * y <= at(o, i))
