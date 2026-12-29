import { decimalsOf, drawnUnit, type InkPoint, type InkStroke, roundedTo } from '@orden/markdown/canvas'
import type { Point } from './geometry'
import { APART, TAP } from './outline'

type Line = Pick<InkStroke, 'unit' | 'points'>
export interface Drawn<Stroke extends Line> {
  stroke: Stroke
  samples: InkPoint[]
  hand: Hand
}
interface Hand {
  readonly px: number
  raw: InkPoint
  tip: InkPoint
  speed: number
  kept: number
}
const CALM = 10
const QUICK = 0.3
const SPEEDING = 8
const PRESSING = 0.35
export function samplesOf(event: PointerEvent): PointerEvent[] {
  const all = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : []
  return all.length ? all : [event]
}
const away = (from: InkPoint, to: InkPoint): number => Math.hypot(to.x - from.x, to.y - from.y)
const share = (cutoff: number, ms: number): number => {
  const turned = (2 * Math.PI * cutoff * ms) / 1000
  return turned / (turned + 1)
}
const mix = (from: number, to: number, by: number): number => from + (to - from) * by
function stored(point: InkPoint, unit: number | undefined): InkPoint {
  const decimals = decimalsOf(unit)
  return {
    x: roundedTo(point.x, decimals),
    y: roundedTo(point.y, decimals),
    pressure: roundedTo(point.pressure, 2),
    tiltX: Math.round(point.tiltX),
    tiltY: Math.round(point.tiltY),
    t: Math.round(point.t),
  }
}
export function drawnFrom<Stroke extends Line>(stroke: Stroke, scale = 1): Drawn<Stroke> {
  const [first] = stroke.points
  if (!first) throw new Error('a stroke begins with a point')
  return {
    stroke: { ...stroke, points: [stored(first, stroke.unit)] },
    samples: [first],
    hand: {
      px: Math.max(1 / scale, drawnUnit(stroke.unit)),
      raw: first,
      tip: first,
      speed: 0,
      kept: 1,
    },
  }
}
function followed(hand: Hand, sample: InkPoint) {
  const { raw, tip, px } = hand
  const ms = Math.max(1, sample.t - raw.t)
  hand.speed = mix(hand.speed, (away(raw, sample) / px / ms) * 1000, share(SPEEDING, ms))
  const by = share(CALM + QUICK * hand.speed, ms)
  hand.raw = sample
  hand.tip = {
    ...sample,
    x: mix(tip.x, sample.x, by),
    y: mix(tip.y, sample.y, by),
    pressure: mix(tip.pressure, sample.pressure, PRESSING),
  }
}
const sound = ({ x, y, pressure, t }: InkPoint): boolean => Number.isFinite(x + y + pressure + t)
export function drawnOn<Stroke extends Line>(drawn: Drawn<Stroke>, came: readonly InkPoint[]): Drawn<Stroke> {
  const { stroke, samples, hand } = drawn
  const { points, unit } = stroke
  points.length = hand.kept
  for (const sample of came) {
    if (!sound(sample)) continue
    samples.push(sample)
    followed(hand, sample)
    const last = points.at(-1)
    const far = last ? away(last, hand.tip) : 0
    if (far < (hand.kept === 1 ? TAP : APART) * hand.px) continue
    points.push(stored(hand.tip, unit))
    hand.kept++
  }
  if (hand.kept > 1) points.push(stored(hand.tip, unit))
  return { ...drawn, stroke: { ...stroke } }
}
const SINCE = 8
export function drawnTo<Stroke extends Line>(drawn: Drawn<Stroke>, at: Point | null): Stroke {
  const { raw } = drawn.hand
  const moved = at !== null && (at.x !== raw.x || at.y !== raw.y)
  return moved ? drawnOn(drawn, [{ ...raw, x: at.x, y: at.y, t: raw.t + SINCE }]).stroke : drawn.stroke
}
