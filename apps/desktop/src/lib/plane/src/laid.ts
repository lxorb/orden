import { type getStrokeOutlinePoints, getStrokePoints } from 'perfect-freehand'
import { drawnUnit, type InkPoint, type InkStroke } from '@orden/markdown/canvas'

export type Laid = Parameters<typeof getStrokeOutlinePoints>[0][number]
export interface Flow {
  readonly unit: number
  readonly size: number
  readonly streamline: number
  readonly step: number
  first: InkPoint | null
  from: InkPoint | null
  over: number
  walked: boolean
  owed: boolean
  last: Laid | null
  run: number
  begun: boolean
}
const STEP = 1
const MOST = 2000
export function flowing(stroke: InkStroke, streamline: number, length = 0): Flow {
  const unit = drawnUnit(stroke.unit)
  return {
    unit,
    size: stroke.size / unit,
    streamline,
    step: Math.max(STEP * unit, length / MOST),
    first: null,
    from: null,
    over: 0,
    walked: false,
    owed: false,
    last: null,
    run: 0,
    begun: false,
  }
}
export function entered(flow: Flow, point: InkPoint, out: Laid[]) {
  const { from, step } = flow
  flow.from = point
  if (!from) {
    flow.first = point
    flow.last = {
      point: [point.x / flow.unit, point.y / flow.unit],
      pressure: point.pressure,
      vector: [1, 1],
      distance: 0,
      runningLength: 0,
    }
    out.push(flow.last)
    return
  }
  const span = Math.hypot(point.x - from.x, point.y - from.y)
  if (span === 0) return
  const lay = (at: InkPoint) => {
    flow.walked = true
    flow.owed = false
    const laid = laidAt(flow, at, false)
    if (laid) out.push(laid)
  }
  for (let at = step - flow.over; at < span; at += step) lay(between(from, point, at / span))
  flow.over = (flow.over + span) % step
  if (flow.over > 0) return
  if (flow.owed) lay(point)
  else flow.owed = true
}
export function ended(flow: Flow, laid: readonly Laid[]): readonly Laid[] {
  const { first, from } = flow
  if (!first || !from) return []
  if (!flow.walked) return pair(flow, first, from)
  const end = laidAt({ ...flow }, from, true)
  return end ? [...laid, end] : laid
}
function pair({ unit, size, streamline }: Flow, first: InkPoint, last: InkPoint): Laid[] {
  const at = ({ x, y, pressure }: InkPoint) => [x / unit, y / unit, pressure]
  return getStrokePoints([at(first), at(last)], { size, streamline, last: true })
}
export function laidThrough(stroke: InkStroke, streamline: number, points: readonly InkPoint[]): readonly Laid[] {
  const [first, second] = points
  if (!first) return []
  if (points.length < 3) return pair(flowing(stroke, streamline), first, second ?? first)
  let length = 0
  for (let one = 1; one < points.length; one++) {
    const from = points[one - 1]
    const to = points[one]
    if (from && to) length += Math.hypot(to.x - from.x, to.y - from.y)
  }
  const flow = flowing(stroke, streamline, length)
  const laid: Laid[] = []
  for (const point of points) entered(flow, point, laid)
  return ended(flow, laid)
}
function laidAt(flow: Flow, point: InkPoint, ends: boolean): Laid | null {
  if (!flow.last) return null
  const ease = ends ? 1 : 0.15 + (1 - flow.streamline) * 0.85
  const [lastX, lastY] = flow.last.point
  const x = lastX + (point.x / flow.unit - lastX) * ease
  const y = lastY + (point.y / flow.unit - lastY) * ease
  if (x === lastX && y === lastY) return null
  const away = Math.hypot(x - lastX, y - lastY)
  flow.run += away
  if (!ends && !flow.begun) {
    if (flow.run < flow.size) return null
    flow.begun = true
  }
  flow.last = {
    point: [x, y],
    pressure: point.pressure,
    vector: [(lastX - x) / away, (lastY - y) / away],
    distance: away,
    runningLength: flow.run,
  }
  return flow.last
}
const COARSE = 1.2
const MOST_ON_A_STEP = 8
export const coarseStep = (size: number, unit: number): number => Math.max(size * COARSE, STEP * unit)
export function smoothed(points: readonly InkPoint[], most: number): readonly InkPoint[] {
  if (points.length < 3) return points
  const out: InkPoint[] = []
  for (let at = 0; at < points.length; at++) reached(points, at, most, (point) => out.push(point))
  return out.length === points.length ? points : out
}
export function reached(points: readonly InkPoint[], at: number, most: number, each: (point: InkPoint) => void) {
  const from = points[at - 1]
  const to = points[at]
  if (!to) return
  if (from) bent(points[at - 2], from, to, points[at + 1], most, each)
  each(to)
}
export function bent(
  came: InkPoint | undefined,
  from: InkPoint,
  to: InkPoint,
  next: InkPoint | undefined,
  most: number,
  each: (point: InkPoint) => void,
  steer = steering,
) {
  const span = Math.hypot(to.x - from.x, to.y - from.y)
  if (span <= most) return
  const before = steer(came, from, to)
  const after = steer(next, to, from)
  const many = Math.min(MOST_ON_A_STEP, Math.ceil(span / most) - 1)
  for (let at = 1; at <= many; at++) each(curved(before, from, to, after, at / (many + 1)))
}
export function rounding(came: InkPoint | undefined, from: InkPoint, to: InkPoint): InkPoint {
  return came ?? mirrored(from, to)
}
export const STRAIGHT_ENOUGH = 0.7
const TINY = 1e-6
function steering(came: InkPoint | undefined, from: InkPoint, to: InkPoint): InkPoint {
  if (!came) return mirrored(from, to)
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
function curved(before: InkPoint, from: InkPoint, to: InkPoint, after: InkPoint, share: number): InkPoint {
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
