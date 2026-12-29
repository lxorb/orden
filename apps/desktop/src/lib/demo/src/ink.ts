import type { InkPoint, InkStroke } from '@orden/markdown/canvas'
import { clamp, jerk, travel } from './motion'
import type { Point } from './pointer'

interface Box extends Point {
  width: number
  height: number
}
type Spot = readonly [x: number, y: number]
const SHEET = { width: 595, height: 842 }
const NOWHERE = { x: 0, y: 0 }
const HOME = { x: 302, y: 300 }
const ringed = (x: number, y: number, wide: number, high: number) =>
  Array.from({ length: 32 }, (_, step): Spot => {
    const turn = -0.7 - (step / 27) * Math.PI * 2
    const out = 0.94 + 0.003 * step + 0.028 * Math.max(0, step - 25)
    return [x + wide * out * Math.cos(turn), y + high * out * Math.sin(turn)]
  })
const word = (...spots: readonly Spot[]) =>
  spots.map(([right, up]): Spot => [294 + 1.45 * (right + 0.2 * up), 187 - 1.45 * up])
const LIGHT = word(
  ...([
    [0, 1.5],
    [3, 5.5],
    [5.4, 12.5],
    [4.6, 16.6],
    [2.9, 13],
    [2.5, 5],
    [3.4, 0.8],
    [5.4, 0.6],
    [7.6, 3.6],
    [8.9, 7.4],
    [8.8, 3],
    [9.8, 0.6],
    [11.6, 1.2],
    [14, 4.4],
    [17, 7.2],
    [14.6, 7.5],
    [12.8, 4.6],
    [13.6, 1.2],
    [16, 1.8],
    [17.8, 7.2],
    [17.6, 1],
    [16.9, -5.2],
    [14.6, -7.8],
    [12.9, -5.8],
    [15, -2.2],
    [19, 1.4],
    [22, 7.4],
    [23.8, 13.8],
    [22.8, 16.8],
    [21.4, 13.4],
    [21, 6],
    [20.8, 0.2],
    [21.4, 4],
    [23.6, 7.2],
    [25.4, 6.2],
    [25.4, 2.6],
    [26.2, 0.6],
    [28, 1.6],
    [30, 5.6],
    [31.6, 12.6],
    [30.8, 6.6],
    [30.8, 1.8],
    [32.2, 0.2],
    [34.4, 1.8],
  ] as const),
)
const MARKS: readonly { wait: number; spots: readonly Spot[] }[] = [
  { wait: 1500, spots: ringed(170.5, 179.4, 25.8, 11.5) },
  { wait: 950, spots: LIGHT },
  { wait: 340, spots: word([28.4, 8.2], [31.5, 8.7], [35, 8.9]) },
  { wait: 420, spots: word([9.6, 11.4], [10, 11]) },
  { wait: 460, spots: word([38.6, 16], [38.4, 10], [38.2, 4.8]) },
  { wait: 280, spots: word([38.2, 0.7], [38.4, 0.4]) },
  {
    wait: 950,
    spots: [
      [150, 224.2],
      [178, 223.2],
      [210, 223.3],
      [241, 223.6],
      [268, 222],
    ],
  },
  {
    wait: 950,
    spots: [
      [254.3, 279.5],
      [256.7, 281.4],
      [258.9, 284.4],
      [263.3, 277.4],
      [270.3, 270.4],
    ],
  },
]
const PACE = 7
const BENT = 3
const RAMP = 24
const mixed = (from: number, to: number, by: number) => from + (to - from) * by
function through(spots: readonly Spot[]): Point[] {
  const at = (index: number) => spots[Math.min(spots.length - 1, Math.max(0, index))] ?? [0, 0]
  const way = spots.slice(1).flatMap((_, leg) => {
    const [one, two, three, four] = [at(leg - 1), at(leg), at(leg + 1), at(leg + 2)] as const
    const steps = Math.ceil(Math.hypot(three[0] - two[0], three[1] - two[1]) * 2)
    const along = (by: number, axis: 0 | 1) => {
      const [a, b, c, d] = [one[axis], two[axis], three[axis], four[axis]]
      return b + (by * (c - a + by * (2 * a - 5 * b + 4 * c - d + by * (3 * (b - c) + d - a)))) / 2
    }
    return Array.from({ length: steps }, (_, step) => ({ x: along(step / steps, 0), y: along(step / steps, 1) }))
  })
  const [x, y] = at(spots.length - 1)
  return [...way, { x, y }]
}
function penned(spots: readonly Spot[]): InkPoint[] {
  const way = through(spots)
  const near = (index: number) => way[Math.min(way.length - 1, Math.max(0, index))] ?? NOWHERE
  const heading = (from: Point, to: Point) => Math.atan2(to.y - from.y, to.x - from.x)
  const inside = (index: number) => jerk(clamp((Math.min(index, way.length - 1 - index) + 1) / RAMP))
  const paces = way.map((here, index) => {
    const turn = heading(here, near(index + BENT)) - heading(near(index - BENT), here)
    const bend = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))
    return Math.min(1, 0.42 / Math.cbrt(bend + 0.02)) * mixed(0.4, 1, inside(index))
  })
  let t = 0
  return way.map((here, index) => {
    const close = paces.slice(Math.max(0, index - BENT), index + BENT + 1)
    const pace = close.reduce((sum, one) => sum + one, 0) / close.length
    const before = near(index - 1)
    if (index) t += (Math.hypot(here.x - before.x, here.y - before.y) * PACE) / pace
    return { ...here, pressure: mixed(0.72, 0.4, pace) * mixed(0.45, 1, inside(index)), tiltX: 0, tiltY: 0, t }
  })
}
const FADED = 500
let clock = 0
const LINES = MARKS.map(({ wait, spots }, index) => {
  const points = penned(spots)
  const from = clock + wait
  clock = from + (points.at(-1)?.t ?? 0)
  return { id: `demo-${index}`, points, from, to: clock, starts: points[0] ?? NOWHERE, ends: points.at(-1) ?? NOWHERE }
})
const GONE = clock + 2800
export const PAGES = GONE + 1000
function drawn(points: readonly InkPoint[], ms: number): InkPoint[] {
  const past = points.filter((one) => one.t <= ms)
  const [last, next] = [past.at(-1), points[past.length]]
  if (!last || !next) return past
  const by = (ms - last.t) / (next.t - last.t)
  return [...past, { ...next, x: mixed(last.x, next.x, by), y: mixed(last.y, next.y, by), t: ms }]
}
function hovering(ms: number): Point {
  const before = LINES.filter((one) => one.to <= ms).at(-1) ?? { ends: HOME, to: 0 }
  const after = LINES.find((one) => one.from > ms) ?? { starts: HOME, from: PAGES }
  const gap = after.from - before.to
  const [rest, lift] = [Math.min(90, gap * 0.1), Math.min(140, gap * 0.3)]
  const left = after.from - rest - ms
  const at = travel(before.ends, after.starts, left - lift / 2, gap - 2 * rest - lift)
  const up = 6 * jerk(clamp((ms - before.to - rest) / lift)) * jerk(clamp(left / lift))
  return { x: at.x + up, y: at.y - up }
}
export function inkAt(
  ms: number,
  box: Box,
  nib: Pick<InkStroke, 'tool' | 'color' | 'size'>,
): { strokes: InkStroke[]; drawing: boolean; tip: Point } {
  const laid = <T extends Point>(one: T): T => ({
    ...one,
    x: box.x + (one.x * box.width) / SHEET.width,
    y: box.y + (one.y * box.height) / SHEET.height,
  })
  const shown = ms < GONE + FADED ? LINES.filter((one) => one.from <= ms) : []
  const opacity = 1 - clamp((ms - GONE) / FADED)
  const strokes = shown.map(({ id, points, from }): InkStroke => {
    return { ...nib, id, opacity, points: drawn(points, ms - from).map(laid) }
  })
  const drawing = shown.some((one) => ms < one.to)
  const { x, y } = (drawing ? strokes.at(-1)?.points.at(-1) : null) ?? laid(hovering(ms))
  return { strokes, drawing, tip: { x, y } }
}
