export const HUB = 44
export const INNER = 150
export const RING = 162
export const OUTER = 300
export const REACH = 340
export const LIFT = 5
export const PULL = 110
const GAP = 6
const CORNER = 12
const SIDES = 4
const WIDEST = 46
const FAN = 196
const WIDENED = 0.3
const SLACK = 25

export type Point = readonly [number, number]
export interface Piece {
  inner: number
  outer: number
  from: number
  to: number
}
export type Aim =
  { readonly open: null; readonly index: null } | { readonly open: number; readonly index: number | null }
export const RESTING: Aim = { open: null, index: null }

export const middleOf = (slot: number, slots: number): number => (slot * 360) / slots
export const quarterOf = (slot: number, slots: number): number => Math.round(middleOf(slot, slots) / 90) % SIDES
const spanOf = (count: number): number => Math.min(WIDEST, FAN / count)
export const turnOf = (from: number, to: number): number => ((to - from + 540) % 360) - 180
const clamp = (value: number, high = 1): number => Math.min(high, Math.max(0, value))
const radians = (angle: number): number => (angle * Math.PI) / 180
const degrees = (angle: number): number => (angle * 180) / Math.PI
const gapAt = (radius: number): number => degrees(GAP / 2 / radius)

export function at(radius: number, angle: number): Point {
  return [radius * Math.cos(radians(angle - 90)), radius * Math.sin(radians(angle - 90))]
}
export function between(from: Point, to: Point, step: number): Point {
  return [from[0] + (to[0] - from[0]) * step, from[1] + (to[1] - from[1]) * step]
}
const angleOf = ([x, y]: Point): number => (degrees(Math.atan2(y, x)) + 450) % 360

export function arcPath({ inner, outer, from, to }: Piece): string {
  const wide = to - from
  if (outer - inner < 1 || wide <= 2 * gapAt(inner)) return ''
  const side = GAP / 2
  const sine = Math.sin(radians(Math.min(89.9, wide / 2)))
  const round = clamp(
    Math.min((outer - inner) / 2, (outer * sine - side) / (1 + sine), (inner * sine - side) / (1 - sine)),
    CORNER,
  )
  const turn = (radius: number) => degrees(Math.asin(Math.min(1, (side + round) / radius)))
  const far = turn(outer - round)
  const near = turn(inner + round)
  const point = ([x, y]: Point) => `${x.toFixed(2)} ${y.toFixed(2)}`
  const edge = (angle: number, toward: number, radius: number) => {
    const [x, y] = at(Math.sqrt(Math.max(0, radius ** 2 - (side + round) ** 2)), angle)
    const [aside, down] = at(side, angle + toward)
    return point([x + aside, y + down])
  }
  const bend = (end: string) => (round > 0.01 ? `A${round.toFixed(2)} ${round.toFixed(2)} 0 0 1 ${end}` : `L${end}`)
  const arc = (radius: number, end: number, off: number, clockwise: 0 | 1) =>
    `A${radius} ${radius} 0 ${wide - 2 * off > 180 ? 1 : 0} ${clockwise} ${point(at(radius, end))}`
  return [
    `M${edge(from, 90, outer - round)}`,
    bend(point(at(outer, from + far))),
    arc(outer, to - far, far, 1),
    bend(edge(to, -90, outer - round)),
    `L${edge(to, -90, inner + round)}`,
    bend(point(at(inner, to - near))),
    arc(inner, from + near, near, 0),
    bend(edge(from, 90, inner + round)),
    'Z',
  ].join('')
}
export function quarterPiece(slot: number, slots: number): Piece {
  const middle = middleOf(slot, slots)
  return { inner: HUB, outer: INNER, from: middle - 180 / slots, to: middle + 180 / slots }
}
export function optionPiece(
  slot: number,
  index: number,
  counts: readonly number[],
  { grown, lift, pull }: { grown: number; lift: number; pull: number },
): Piece {
  const count = counts[slot] ?? 0
  const span = spanOf(count) * clamp(grown) ** 0.8
  const centre = middleOf(slot, counts.length) + (index + 0.5 - count / 2) * span
  const pulled = Math.max(0, pull)
  const half = (span / 2) * (1 + WIDENED * clamp(pulled / PULL))
  const inner = RING + LIFT * lift
  return { inner, outer: inner + (OUTER - RING) * grown + pulled, from: centre - half, to: centre + half }
}
export function centreOf({ inner, outer, from, to }: Piece): Point {
  return at((inner + outer) / 2, (from + to) / 2)
}

function optionAt(slot: number, angle: number, counts: readonly number[], slack: number): number | null {
  const count = counts[slot] ?? 0
  const half = (count * spanOf(count)) / 2
  const off = turnOf(middleOf(slot, counts.length), angle)
  if (Math.abs(off) > half + slack) return null
  return clamp(Math.floor((off + half) / spanOf(count)), count - 1)
}
const slotAt = (angle: number, slots: number): number => Math.round(angle / (360 / slots)) % slots
export function aimed(point: Point, open: number | null, counts: readonly number[]): { aim: Aim; pull: number } {
  const reach = Math.hypot(...point)
  const pull = Math.max(0, reach - OUTER)
  if (reach < HUB) return { aim: RESTING, pull }
  const angle = angleOf(point)
  const slot = slotAt(angle, counts.length)
  if (reach < RING) return { aim: { open: slot, index: null }, pull }
  const kept = open === null ? null : optionAt(open, angle, counts, SLACK)
  if (open !== null && kept !== null) return { aim: { open, index: kept }, pull }
  return { aim: { open: slot, index: optionAt(slot, angle, counts, Infinity) }, pull }
}
export function hovered(point: Point, open: number | null, counts: readonly number[]): Aim {
  const reach = Math.hypot(...point)
  const angle = angleOf(point)
  if (reach < HUB) return RESTING
  if (reach < INNER) return { open: slotAt(angle, counts.length), index: null }
  if (open === null || reach > OUTER + LIFT) return RESTING
  const index = optionAt(open, angle, counts, 0)
  return index === null ? RESTING : { open, index: reach < RING ? null : index }
}

const walk = (edges: readonly ((step: number) => Point)[], each: number): Point[] =>
  edges.flatMap((edge) => Array.from({ length: each }, (_, step) => edge(step / each)))
export function outlineOf({ inner, outer, from, to }: Piece, each: number): Point[] {
  const near = gapAt(inner)
  const far = gapAt(outer)
  const arc = (radius: number, start: number, end: number) => (step: number) => at(radius, start + (end - start) * step)
  const line = (start: Point, end: Point) => (step: number) => between(start, end, step)
  return walk(
    [
      arc(outer, from + far, to - far),
      line(at(outer, to - far), at(inner, to - near)),
      arc(inner, to - near, from + near),
      line(at(inner, from + near), at(outer, from + far)),
    ],
    each,
  )
}
export function frameOutline(quarter: number, each: number): Point[] {
  const corner = (one: number): Point => [one % SIDES === 1 || one % SIDES === 2 ? 1 : 0, one % SIDES > 1 ? 1 : 0]
  return walk(
    Array.from(
      { length: SIDES },
      (_, edge) => (step: number) => between(corner(quarter + edge), corner(quarter + edge + 1), step),
    ),
    each,
  )
}
