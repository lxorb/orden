import { describe, expect, test } from 'vitest'
import type { InkPoint, InkStroke } from '@orden/markdown/canvas'
import { awayFromSegment, drawnFrom, drawnOn, drawnTo, type Point, samplesOf } from './api'
import { written } from '../test/handwriting'

const at = (x: number, y: number, pressure = 0.5, t = 0): InkPoint => ({ x, y, pressure, tiltX: 0, tiltY: 0, t })
const begun = (sample: InkPoint, scale = 1, unit?: number) => {
  const one: InkStroke = { id: 's', tool: 'pen', color: 'ink', size: 2, points: [sample], ...(unit ? { unit } : {}) }
  return drawnFrom(one, scale)
}
const drawn = ([first, ...rest]: InkPoint[]) => drawnOn(begun(first!), rest)
const away = (from: readonly Point[], line: readonly Point[]) =>
  from.map((one) => Math.min(...line.slice(1).map((to, index) => awayFromSegment(one, line[index]!, to))))
const event = (over: Partial<PointerEvent>) => over as PointerEvent

describe('what the hand did between two events', () => {
  test('is every sample the browser held back, and the event itself where it says none', () => {
    const [one, two] = [event({ clientX: 1 }), event({ clientX: 2 })]
    expect(samplesOf(event({ getCoalescedEvents: () => [one, two] }))).toEqual([one, two])
    const bare = event({ getCoalescedEvents: () => [] })
    expect(samplesOf(bare)).toEqual([bare])
    expect(samplesOf(one)).toEqual([one])
  })
})
describe('a line under the pen', () => {
  test('only grows: every point but the last stays the very same one', () => {
    const [first, ...rest] = written(3)
    let line = begun(first!)
    let before = [...line.stroke.points]
    for (const sample of rest) {
      line = drawnOn(line, [sample])
      const { points } = line.stroke
      before.slice(0, Math.max(1, before.length - 1)).forEach((one, index) => expect(points[index]).toBe(one))
      before = [...points]
    }
    expect(before.length).toBeGreaterThan(60)
  })
  test('never runs ahead of the hand, and lies within a pixel of where the hand went', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const samples = written(seed)
      const strays = [...away(drawn(samples).stroke.points, samples)].sort((one, other) => one - other)
      expect(strays[Math.floor(strays.length * 0.95)]).toBeLessThan(1)
      expect(strays.at(-1)).toBeLessThan(2)
    }
  })
  test('is the same whichever events brought the samples', () => {
    const [first, ...rest] = written(5)
    const single = rest.reduce((one, sample) => drawnOn(one, [sample]), begun(first!))
    expect(single.stroke).toEqual(drawnOn(begun(first!), rest).stroke)
  })
  test.each([4, 16])('is the same line on the screen at %sx', (scale) => {
    const samples = written(5)
    const [first, ...rest] = samples.map((one) => ({ ...one, x: one.x / scale, y: one.y / scale }))
    const closer = drawnOn(begun(first!, scale, 1 / scale), rest).stroke.points
    const plain = drawn(samples).stroke.points
    expect(Math.abs(closer.length - plain.length)).toBeLessThan(plain.length * 0.05)
    const shown = closer.map((one) => ({ x: one.x * scale, y: one.y * scale }))
    expect(Math.max(...away(shown, plain))).toBeLessThan(1)
  })
  test('is not changed by lifting the pen where it was', () => {
    const samples = written(8)
    const line = drawn(samples)
    const shown = [...line.stroke.points]
    expect(drawnTo(line, samples.at(-1)!).points).toEqual(shown)
    expect(drawnTo(line, null).points).toEqual(shown)
  })
  test('goes on towards where the hand lifted', () => {
    const line = drawn([at(0, 0, 0.5, 0), at(20, 0, 0.5, 8), at(40, 0, 0.5, 16)])
    const shown = line.stroke.points.at(-1)!.x
    const last = drawnTo(line, at(60, 0)).points.at(-1)!.x
    expect(last).toBeGreaterThan(shown)
    expect(last).toBeLessThanOrEqual(60)
  })
  test.each([0.25, 1, 8])('is the point it began with while it wobbles in place at %sx', (scale) => {
    const near = [at(1 / scale, 1 / scale, 0.7, 8), at(0, 0, 0.3, 16)]
    const line = drawnOn(begun(at(0, 0, 0.1), scale, 1 / scale), near)
    expect(drawnTo(line, null).points).toEqual([at(0, 0, 0.1)])
  })
  test('leaves out a sample that is nowhere', () => {
    const [first, ...rest] = written(2)
    const holed = [...rest.slice(0, 9), at(Number.NaN, 0), at(Infinity, 3), ...rest.slice(9)]
    expect(drawnOn(begun(first!), holed).stroke.points).toEqual(drawnOn(begun(first!), rest).stroke.points)
  })
})
