import { drawnUnit, type InkPoint, type InkStroke } from '@orden/markdown/canvas'
import type { Point } from './geometry'
import { bent, coarseStep, rounding } from './laid'

type Line = Pick<InkStroke, 'size' | 'unit' | 'points'>
export interface Drawn<Stroke extends Line> {
  stroke: Stroke
  samples: InkPoint[]
}
export function samplesOf(event: PointerEvent): PointerEvent[] {
  const all = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : []
  return all.length ? all : [event]
}
export const drawnFrom = <Stroke extends Line>(stroke: Stroke): Drawn<Stroke> => ({
  stroke: { ...stroke, points: [...stroke.points] },
  samples: [...stroke.points],
})
function settle({ size, unit, points }: Line, samples: readonly InkPoint[], next?: InkPoint) {
  const [from, to] = [samples.at(-2), samples.at(-1)]
  if (!from || !to) return
  points.pop()
  bent(samples.at(-3), from, to, next, coarseStep(size, drawnUnit(unit)), (point) => points.push(point), rounding)
  points.push(to)
}
export function drawnOn<Stroke extends Line>(
  { stroke, samples }: Drawn<Stroke>,
  came: readonly InkPoint[],
): Drawn<Stroke> {
  const { points } = stroke
  for (const sample of came) {
    const last = samples.at(-1)
    if (last?.x === sample.x && last.y === sample.y) {
      const pressed = { ...sample, pressure: Math.max(last.pressure, sample.pressure) }
      points[points.length - 1] = pressed
      samples[samples.length - 1] = pressed
      continue
    }
    settle(stroke, samples, sample)
    points.push(sample)
    samples.push(sample)
  }
  return { stroke: { ...stroke }, samples }
}
export function drawnTo<Stroke extends Line>({ stroke, samples }: Drawn<Stroke>, at: Point | null): Stroke {
  const done = { stroke: { ...stroke, points: [...stroke.points] }, samples: samples.slice(-3) }
  const last = done.samples.at(-1)
  if (at && last) drawnOn(done, [{ ...last, x: at.x, y: at.y }])
  settle(done.stroke, done.samples)
  return done.stroke
}
