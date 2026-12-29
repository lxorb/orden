import type { InkPoint } from '@orden/markdown/canvas'

const MOST_ON_A_STEP = 8
const COARSE = 1.2
export const coarse = (size: number, unit: number): number => Math.max(size * COARSE, unit)
export function smoothed(points: readonly InkPoint[], most: number): InkPoint[] {
  const out: InkPoint[] = []
  for (let at = 0; at < points.length; at++) curved(points, at, most, (point) => out.push(point))
  return out
}
export function curved(points: readonly InkPoint[], at: number, most: number, each: (point: InkPoint) => void) {
  const from = points[at - 1]
  const to = points[at]
  if (!to) return
  const span = from ? Math.hypot(to.x - from.x, to.y - from.y) : 0
  if (from && span > most) {
    const before = steering(points[at - 2], from, to)
    const after = steering(points[at + 1], to, from)
    const many = Math.min(MOST_ON_A_STEP, Math.ceil(span / most) - 1)
    for (let one = 1; one <= many; one++) each(onCurve(before, from, to, after, one / (many + 1)))
  }
  each(to)
}
const STRAIGHT_ENOUGH = 0.7
const TINY = 1e-6
const NO_TIME_TO_STOP = 40
function steering(came: InkPoint | undefined, from: InkPoint, to: InkPoint): InkPoint {
  if (!came) return mirrored(from, to)
  const took = Math.abs(to.t - came.t)
  if (took > 0 && took < NO_TIME_TO_STOP) return came
  const inX = from.x - came.x
  const inY = from.y - came.y
  const outX = to.x - from.x
  const outY = to.y - from.y
  const along = (inX * outX + inY * outY) / Math.max(TINY, Math.hypot(inX, inY) * Math.hypot(outX, outY))
  return along < STRAIGHT_ENOUGH ? mirrored(from, to) : came
}
function mirrored(from: InkPoint, to: InkPoint): InkPoint {
  return { ...from, x: 2 * from.x - to.x, y: 2 * from.y - to.y }
}
function onCurve(before: InkPoint, from: InkPoint, to: InkPoint, after: InkPoint, share: number): InkPoint {
  const span = (a: InkPoint, b: InkPoint) =>
    Math.max(TINY, Math.sqrt(Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y))))
  const first = span(before, from)
  const middle = span(from, to)
  const last = span(to, after)
  const dx = to.x - from.x
  const dy = to.y - from.y
  const fromX = dx + middle * ((from.x - before.x) / first - (to.x - before.x) / (first + middle))
  const fromY = dy + middle * ((from.y - before.y) / first - (to.y - before.y) / (first + middle))
  const toX = dx + middle * ((after.x - to.x) / last - (after.x - from.x) / (middle + last))
  const toY = dy + middle * ((after.y - to.y) / last - (after.y - from.y) / (middle + last))
  const t = share
  const t2 = t * t
  const t3 = t2 * t
  const here = 2 * t3 - 3 * t2 + 1
  const there = -2 * t3 + 3 * t2
  const leaving = t3 - 2 * t2 + t
  const arriving = t3 - t2
  return {
    ...between(from, to, share),
    x: here * from.x + there * to.x + leaving * fromX + arriving * toX,
    y: here * from.y + there * to.y + leaving * fromY + arriving * toY,
  }
}
export function between(from: InkPoint, to: InkPoint, share: number): InkPoint {
  const mix = (a: number, b: number) => a + (b - a) * share
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    pressure: mix(from.pressure, to.pressure),
    tiltX: mix(from.tiltX, to.tiltX),
    tiltY: mix(from.tiltY, to.tiltY),
    t: Math.round(mix(from.t, to.t)),
  }
}
