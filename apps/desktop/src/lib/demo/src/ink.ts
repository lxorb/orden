import type { InkPoint, InkStroke } from '@orden/markdown/canvas'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}
interface Mark {
  id: string
  from: number
  to: number
  path: (k: number) => [number, number]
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
  {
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
  },
]
const ERASED = { from: 0.86, to: 0.96 }
const SETTLE = 0.012
const LIFT = 0.008
interface Way {
  at: number
  mark: Mark
  k: number
}
const WAYS: readonly Way[] = (() => {
  const ways: Way[] = MARKS.flatMap((mark) => [
    { at: mark.from - SETTLE, mark, k: 0 },
    { at: mark.from, mark, k: 0 },
    { at: mark.to, mark, k: 1 },
    { at: mark.to + LIFT, mark, k: 1 },
  ])
  const last = MARKS.at(-1) ?? RING
  ways.push({ at: ERASED.from - 0.04, mark: last, k: 1 })
  const each = (ERASED.to - ERASED.from) / MARKS.length
  for (const [index, mark] of [...MARKS].reverse().entries()) {
    const gone = ERASED.from + each * (index + 1)
    ways.push({ at: gone - each * 0.1, mark, k: 0.5 }, { at: gone, mark, k: 0.5 })
  }
  ways.push({ at: 1 + RING.from - SETTLE, mark: RING, k: 0 })
  return ways
})()
const onBox = (box: Box, [u, v]: [number, number]) => ({ x: box.x + box.width * u, y: box.y + box.height * v })
export function pointsAlong(
  path: (k: number) => { x: number; y: number },
  until: number,
  steps: number,
  pressure: number,
  every: number,
): InkPoint[] {
  const reach = until * (steps - 1)
  const whole = Math.floor(reach)
  const along = Array.from({ length: whole + 1 }, (_, step) => step / (steps - 1))
  if (reach > whole || along.length < 2) along.push(until)
  return along.map((k) => ({
    ...path(k),
    pressure: pressure + 0.15 * Math.sin(k * Math.PI),
    tiltX: 0,
    tiltY: 0,
    t: Math.round(k * (steps - 1) * every),
  }))
}
const pointsOf = (mark: Mark, box: Box, until = 1) => pointsAlong((k) => onBox(box, mark.path(k)), until, STEPS, 0.5, 6)
function hovering(phase: number, box: Box): { x: number; y: number } {
  const first = WAYS[0]
  const at = first && phase < first.at ? phase + 1 : phase
  const after = WAYS.findIndex((one) => one.at > at)
  const to = WAYS[after]
  const from = WAYS[after - 1]
  if (!to || !from) {
    const end = WAYS.at(-1) ?? { mark: RING, k: 0 }
    return onBox(box, end.mark.path(end.k))
  }
  const k = ease((at - from.at) / (to.at - from.at))
  const one = onBox(box, from.mark.path(from.k))
  const other = onBox(box, to.mark.path(to.k))
  return { x: one.x + (other.x - one.x) * k, y: one.y + (other.y - one.y) * k }
}
export function inkAt(
  phase: number,
  box: Box,
  colour: string,
): { strokes: InkStroke[]; drawing: boolean; tip: { x: number; y: number } } {
  const stroke = (mark: Mark, points: InkPoint[]): InkStroke => ({
    id: `demo-${mark.id}`,
    tool: 'pen',
    color: colour,
    size: 2.6,
    points,
  })
  const gone = Math.floor(((phase - ERASED.from) / (ERASED.to - ERASED.from)) * MARKS.length)
  const left = phase < ERASED.from ? MARKS.length : Math.max(0, MARKS.length - Math.max(0, gone))
  const strokes: InkStroke[] = []
  let tip: { x: number; y: number } | null = null
  for (const [index, mark] of MARKS.entries()) {
    if (index >= left || phase < mark.from) continue
    const done = phase >= mark.to
    const until = done ? 1 : ease((phase - mark.from) / (mark.to - mark.from))
    const points = pointsOf(mark, box, until)
    strokes.push(stroke(mark, points))
    const last = points.at(-1)
    if (!done && last) tip = { x: last.x, y: last.y }
  }
  return { strokes, drawing: tip !== null, tip: tip ?? hovering(phase, box) }
}
