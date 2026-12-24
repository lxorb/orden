import type { InkPoint, InkStroke } from '@orden/markdown/canvas'
import { clamp } from './motion'
import type { Point } from './pointer'

interface Box extends Point {
  width: number
  height: number
}
interface Mark {
  id: string
  from: number
  to: number
  path: (k: number) => readonly [u: number, v: number]
}
const STEPS = 160
const ease = (value: number) => value * value * (3 - 2 * value)
const RING: Mark = {
  id: 'ring',
  from: 0.1,
  to: 0.2,
  path: (k) => {
    const turn = Math.PI * 2 * (k * 1.08) - 2.6
    const wobble = 1 + 0.04 * Math.sin(k * 7)
    return [0.31 + 0.078 * wobble * Math.cos(turn), 0.212 + 0.016 * wobble * Math.sin(turn)]
  },
}
const ARROW: Mark = {
  id: 'arrow',
  from: 0.65,
  to: 0.72,
  path: (k) => {
    if (k < 0.7) {
      const t = ease(k / 0.7)
      return [0.66 - 0.18 * t, 0.31 - 0.05 * t - 0.02 * Math.sin(t * Math.PI)]
    }
    const t = ease((k - 0.7) / 0.3)
    return [0.48 + 0.025 * t, 0.26 + 0.012 * t]
  },
}
const MARKS: readonly Mark[] = [
  RING,
  {
    id: 'line',
    from: 0.27,
    to: 0.33,
    path: (k) => [0.245 + 0.21 * k, 0.347 + 0.004 * Math.sin(k * Math.PI * 2) - 0.002 * k],
  },
  {
    id: 'tick',
    from: 0.4,
    to: 0.445,
    path: (k) => {
      if (k < 0.3) {
        const t = ease(k / 0.3)
        return [0.52 + 0.022 * t, 0.37 + 0.02 * t]
      }
      const t = ease((k - 0.3) / 0.7)
      return [0.542 + 0.07 * t, 0.39 - 0.055 * t - 0.01 * Math.sin(t * Math.PI)]
    },
  },
  {
    id: 'range',
    from: 0.52,
    to: 0.58,
    path: (k) => [0.245 + 0.2 * k, 0.266 + 0.005 * Math.sin(k * Math.PI * 5)],
  },
  ARROW,
]
const ERASED = 0.86
const EACH = 0.1 / MARKS.length
const SETTLE = 0.012
const LIFT = 0.008
interface Way {
  at: number
  mark: Mark
  k: number
}
const HOME: Way = { at: 1 + RING.from - SETTLE, mark: RING, k: 0 }
const WAYS: readonly Way[] = [
  ...MARKS.flatMap((mark) => [
    { at: mark.from - SETTLE, mark, k: 0 },
    { at: mark.from, mark, k: 0 },
    { at: mark.to, mark, k: 1 },
    { at: mark.to + LIFT, mark, k: 1 },
  ]),
  { at: ERASED - 0.04, mark: ARROW, k: 1 },
  ...[...MARKS].reverse().flatMap((mark, index) => {
    const gone = ERASED + EACH * (index + 1)
    return [
      { at: gone - EACH * 0.1, mark, k: 0.5 },
      { at: gone, mark, k: 0.5 },
    ]
  }),
  HOME,
]
const spot = (mark: Mark, k: number, box: Box): Point => {
  const [u, v] = mark.path(k)
  return { x: box.x + box.width * u, y: box.y + box.height * v }
}
function pointsOf(mark: Mark, box: Box, until: number): InkPoint[] {
  const reach = until * (STEPS - 1)
  const along = Array.from({ length: Math.floor(reach) + 1 }, (_, step) => step / (STEPS - 1))
  if (reach % 1 || along.length < 2) along.push(until)
  return along.map((k) => ({
    ...spot(mark, k, box),
    pressure: 0.5 + 0.15 * Math.sin(k * Math.PI),
    tiltX: 0,
    tiltY: 0,
    t: Math.round(k * (STEPS - 1) * 6),
  }))
}
function hovering(phase: number, box: Box): Point {
  const at = phase < RING.from - SETTLE ? phase + 1 : phase
  const from = WAYS.filter((one) => one.at < at).at(-1) ?? HOME
  const to = WAYS.find((one) => one.at >= at) ?? HOME
  const k = ease((at - from.at) / (to.at - from.at))
  const one = spot(from.mark, from.k, box)
  const other = spot(to.mark, to.k, box)
  return { x: one.x + (other.x - one.x) * k, y: one.y + (other.y - one.y) * k }
}
export function inkAt(phase: number, box: Box, color: string): { strokes: InkStroke[]; drawing: boolean; tip: Point } {
  const gone = Math.max(0, Math.floor((phase - ERASED) / EACH))
  let tip: Point | undefined
  const strokes = MARKS.slice(0, Math.max(0, MARKS.length - gone))
    .filter((mark) => phase >= mark.from)
    .map((mark): InkStroke => {
      const by = clamp((phase - mark.from) / (mark.to - mark.from))
      const points = pointsOf(mark, box, ease(by))
      if (by < 1) tip = points.at(-1)
      return { id: `demo-${mark.id}`, tool: 'pen', color, size: 2.6, points }
    })
  return { strokes, drawing: !!tip, tip: tip ?? hovering(phase, box) }
}
