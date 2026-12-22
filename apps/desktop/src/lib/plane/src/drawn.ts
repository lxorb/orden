import { drawnUnit, type InkPoint, type InkStroke } from '@orden/markdown/canvas'
import type { Point } from './geometry'
import { bent, coarseStep, rounding } from './ink'

type Line = Pick<InkStroke, 'size' | 'unit' | 'points'>
export interface Drawn<Stroke extends Line> {
  stroke: Stroke
  samples: readonly InkPoint[]
}
export function samplesOf(event: PointerEvent): PointerEvent[] {
  const all = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : []
  return all.length ? all : [event]
}
export const drawnFrom = <Stroke extends Line>(stroke: Stroke): Drawn<Stroke> => ({ stroke, samples: stroke.points })
function settle(line: Line, points: InkPoint[], samples: readonly InkPoint[], next?: InkPoint) {
  const [from, to] = [samples.at(-2), samples.at(-1)]
  if (!from || !to) return
  const step = coarseStep(line.size, drawnUnit(line.unit))
  points.pop()
  bent(samples.at(-3), from, to, next, step, (point) => points.push(point), rounding)
  points.push(to)
}
export function drawnOn<Stroke extends Line>(drawn: Drawn<Stroke>, came: readonly InkPoint[]): Drawn<Stroke> {
  const points = [...drawn.stroke.points]
  const samples = [...drawn.samples]
  for (const sample of came) {
    const last = samples.at(-1)
    if (last?.x === sample.x && last.y === sample.y) {
      const pressed = { ...sample, pressure: Math.max(last.pressure, sample.pressure) }
      points[points.length - 1] = pressed
      samples[samples.length - 1] = pressed
      continue
    }
    settle(drawn.stroke, points, samples, sample)
    points.push(sample)
    samples.push(sample)
  }
  return { stroke: { ...drawn.stroke, points }, samples }
}
export function drawnTo<Stroke extends Line>(drawn: Drawn<Stroke>, at: Point | null): Stroke {
  const last = drawn.samples.at(-1)
  const { stroke, samples } = at && last ? drawnOn(drawn, [{ ...last, x: at.x, y: at.y }]) : drawn
  const points = [...stroke.points]
  settle(stroke, points, samples)
  return { ...stroke, points }
}
