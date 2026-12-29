import { around, type Box, least, most } from './layout'
import { at, boundsOf, boxOutline, joined, middleOf, moved, N, type Outline, outlined, TAU, WAYS } from './outline'

export const PAD = 16
export const CLEAR = 12
const SEAM = 4
const STEP = 8
const WOBBLE = 6
const SWAYS = 36
export const SWAY_MS = 9000
const ROUND = 4
const DUAL = ROUND / (ROUND - 1)
const SWELL = 2 ** (1 / ROUND)
const SOFT = Math.round((N * 0.4) / TAU)
const SOFTNESS = Array.from(
  { length: 2 * SOFT + 1 },
  (_, k) => 0.5 + 0.5 * Math.cos((Math.PI * (k - SOFT)) / (SOFT + 1)),
)
const SOFT_SUM = SOFTNESS.reduce((sum, one) => sum + one, 0)
type Point = readonly [number, number]
interface Press {
  x: number
  y: number
  at: number
  from: number
  bend: number
  middle: number
}
export interface Bubble {
  reach: Outline
  points: readonly Point[]
}
const roundOf = (box: Box): Outline => {
  const [a, b] = [(box.w / 2 + PAD) * SWELL, (box.h / 2 + PAD) * SWELL]
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2]
  return outlined((x, y) => cx * x + cy * y + (Math.abs(a * x) ** DUAL + Math.abs(b * y) ** DUAL) ** (1 / DUAL))
}
export function restingOf(boxes: readonly Box[]): Outline {
  const all = around(boxes) ?? { x: 0, y: 0, w: 0, h: 0 }
  const share = Math.max(0, 1 - all.w / Math.max(all.h, 1))
  const lifts = boxes.map(({ y, h }) => (y + h / 2 - all.y - all.h / 2) * share)
  const long = most(lifts.map(Math.abs))
  const round = joined(boxes.map((box, i) => roundOf({ ...box, y: box.y - (lifts[i] ?? 0) })))
  const { x, y } = middleOf(round)
  const own = moved(round, -x, -y)
  const soft = outlined((_x, _y, i) => {
    let sum = 0
    for (let k = -SOFT; k <= SOFT; k++) sum += at(own, i + k) * (SOFTNESS[k + SOFT] ?? 0)
    return sum / SOFT_SUM
  })
  const lacking = Math.max(0, most(WAYS.map((_, i) => at(own, i) - at(soft, i))))
  return outlined((wx, wy, i) => at(soft, i) + lacking + Math.abs(wy) * long + x * wx + y * wy)
}
export function outlineOf(boxes: readonly Box[], above = 0, wide = 0): Outline {
  const bubble = restingOf(boxes)
  if (above <= 0) return bubble
  return joined([
    bubble,
    boxOutline({ x: middleOf(bubble).x - wide / 2, y: boundsOf(bubble).y - above, w: wide, h: above }),
  ])
}
function cut(points: readonly Point[], x: number, y: number, far: number): Point[] {
  const side = ([px, py]: Point) => px * x + py * y - far
  const out: Point[] = []
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length] ?? a
    const [sa, sb] = [side(a), side(b)]
    const f = sa / (sa - sb)
    if (sa <= 0) out.push(a)
    if (sa <= 0 !== sb <= 0) out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])
  })
  return out
}
function hullOf(reach: Outline): Point[] {
  const { x, y, w, h } = boundsOf(reach)
  const corners: Point[] = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]
  return WAYS.reduce((points, [wx, wy], i) => (i % (N / 4) ? cut(points, wx, wy, at(reach, i)) : points), corners)
}
function pressed(points: readonly Point[], { x, y, at, from, bend, middle }: Press): readonly Point[] {
  const alongs = points.map(([px, py]) => px * x + py * y)
  const across = points.map(([px, py]) => py * x - px * y)
  const reach = most(alongs)
  const over = reach - at
  if (over <= 0) return points
  const span = reach - from
  const back = (by: (along: number, i: number) => number) =>
    points.map(([px, py], i): Point => {
      const far = by(alongs[i] ?? 0, i)
      return [px - far * x, py - far * y]
    })
  if (span <= over) return back((along) => Math.max(0, along - at))
  const steepest = span / over
  const c = Math.min(2, Math.max(1, 0.75 * steepest))
  const steep = c >= 1.5 ? c : (3 - c) ** 2 / (3 * (2 - c))
  const smooth = steep < 0.95 * steepest
  const power = (1 + steepest) / 2
  const ease = (u: number) => (smooth ? (3 - c) * u * u + (c - 2) * u * u * u : u ** power)
  const bent = Math.max(0, Math.min(bend, 2 * over, 0.9 * (span / (smooth ? steep : power) - over)))
  const half = Math.max(most(across) - middle, middle - least(across)) || 1
  return back((along, i) => {
    const share = (along - from) / span
    return share <= 0 ? 0 : ease(Math.min(share, 1)) * (over + bent * (((across[i] ?? 0) - middle) / half) ** 2)
  })
}
function even(points: readonly Point[]): readonly Point[] {
  const ends = points.map((a, i) => [a, points[(i + 1) % points.length] ?? a] as const)
  const long = ends.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]))
  const total = long.reduce((sum, one) => sum + one, 0)
  const count = Math.max(12, Math.ceil(total / STEP))
  let i = 0
  let before = 0
  return Array.from({ length: count }, (_, k): Point => {
    const want = (k / count) * total
    while (i < ends.length - 1 && before + (long[i] ?? 0) < want) before += long[i++] ?? 0
    const [a, b] = ends[i] ?? [
      [0, 0],
      [0, 0],
    ]
    const f = long[i] ? (want - before) / (long[i] ?? 1) : 0
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
  })
}
function apart(one: Bubble, other: Bubble, near: Outline, far: Outline) {
  const gaps = WAYS.map((_, i) => -at(far, i + N / 2) - at(near, i))
  const widest = most(gaps)
  const best = gaps.indexOf(widest)
  const [x, y] = WAYS[best] ?? [1, 0]
  if (widest <= 0) return
  const middle = at(near, best) + widest / 2
  const clear = Math.min(SEAM, widest / 2)
  const margin = Math.min(CLEAR / 2, widest / 2 - clear)
  const bend = Math.max(0, widest / 2 - clear - margin)
  const across =
    (Math.max(-at(one.reach, best - N / 4), -at(other.reach, best - N / 4)) +
      Math.min(at(one.reach, best + N / 4), at(other.reach, best + N / 4))) /
    2
  one.points = pressed(one.points, { x, y, at: middle - clear, from: at(near, best) + margin, bend, middle: across })
  other.points = pressed(other.points, {
    x: -x,
    y: -y,
    at: -(middle + clear),
    from: at(far, best + N / 2) + margin,
    bend,
    middle: -across,
  })
}
export function bubblesOf(all: readonly (readonly Box[])[]): Bubble[] {
  const bubbles = all.map((boxes): Bubble => {
    const reach = restingOf(boxes)
    return { reach, points: even(hullOf(reach)) }
  })
  const tight = all.map((boxes) => joined(boxes.map(boxOutline)))
  bubbles.forEach((one, i) => {
    const near = tight[i]
    bubbles.slice(i + 1).forEach((other, k) => {
      const far = tight[i + 1 + k]
      if (near && far) apart(one, other, near, far)
    })
  })
  return bubbles.map(({ reach, points }) => ({ reach, points: even(points) }))
}
export function pathOf(points: readonly Point[]): string {
  const n = points.length
  const r = (value: number) => Math.round(value * 10) / 10
  const of = (i: number) => points[(i + n) % n] ?? [0, 0]
  const curves = points.map(([bx, by], i) => {
    const [[ax, ay], [cx, cy], [ex, ey]] = [of(i - 1), of(i + 1), of(i + 2)]
    const [out, back] = [
      [bx + (cx - ax) / 6, by + (cy - ay) / 6],
      [cx - (ex - bx) / 6, cy - (ey - by) / 6],
    ] as const
    return `C${[...out, ...back, cx, cy].map(r).join(' ')}`
  })
  return n ? `M${of(0).map(r).join(' ')}${curves.join('')}Z` : ''
}
export function crownOf(points: readonly Point[]): { x: number; y: number } {
  const across = points.map(([x]) => x)
  return { x: (least(across) + most(across)) / 2, y: least(points.map(([, y]) => y)) }
}
export function wobbleOf(size: number, seed: number): Keyframe[] {
  const by = Math.min(WOBBLE / Math.max(size, 1), 0.03)
  const turn = (by * 90) / Math.PI
  const p = seed * TAU
  return Array.from({ length: SWAYS + 1 }, (_, k) => {
    const a = (k / SWAYS) * TAU
    const sx = 1 + by * (0.6 * Math.sin(a + p) + 0.4 * Math.sin(3 * a + 2 * p))
    const sy = 1 + by * (0.6 * Math.sin(a + p + 2.1) + 0.4 * Math.sin(2 * a + 3 * p))
    const rotate = turn * Math.sin(2 * a + p + 1.3)
    return { transform: `rotate(${rotate.toFixed(4)}deg) scale(${sx.toFixed(5)}, ${sy.toFixed(5)})` }
  })
}
