import { describe, expect, test } from 'vitest'
import type { InkPoint, InkStroke } from '@orden/markdown/canvas'
import {
  awayFromSegment,
  type Drawn,
  drawnFrom,
  drawnOn,
  drawnTo,
  outlineOf,
  type Point,
  samplesOf,
  tidied,
} from './api'

const at = (x: number, y: number, pressure = 0.5, t = 0): InkPoint => ({ x, y, pressure, tiltX: 0, tiltY: 0, t })
const begun = (sample: InkPoint): Drawn<InkStroke> =>
  drawnFrom({ id: 's', tool: 'pen', color: 'ink', size: 2, points: [sample] })
const drawn = ([first, ...rest]: InkPoint[]) => drawnOn(begun(first!), rest)
function sharpest(line: readonly Point[]): number {
  const ways = line.slice(1).map((to, one) => Math.atan2(to.y - line[one]!.y, to.x - line[one]!.x))
  const turns = ways
    .slice(1)
    .map((way, one) => Math.abs(Math.atan2(Math.sin(way - ways[one]!), Math.cos(way - ways[one]!))))
  return Math.max(...turns)
}
const away = (from: readonly Point[], line: readonly Point[]) =>
  Math.max(...from.map((one) => Math.min(...line.slice(1).map((to, index) => awayFromSegment(one, line[index]!, to)))))
const round = (degrees: number, radius = 40) =>
  Array.from({ length: Math.floor(330 / degrees) + 1 }, (_one, index) => {
    const turn = (index * degrees * Math.PI) / 180
    return at(Math.cos(turn) * radius, Math.sin(turn) * radius, 0.5, index * 16)
  })
const REPORTED = [
  [157, 85],
  [136, 99],
  [111, 128],
  [92, 167],
  [82, 207],
  [86, 244],
  [106, 258],
  [128, 256],
  [158, 246],
].map(([x, y], index) => at(x!, y!, 0.5, index * 16))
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
describe('a line drawn through samples', () => {
  test.each([30, 50, 72, 90])('is round where the hand went round with %s degrees between two samples', (degrees) => {
    const samples = round(degrees)
    for (let count = 4; count <= samples.length; count++) {
      const line = drawn(samples.slice(0, count)).stroke.points
      expect(sharpest(line.slice(0, line.indexOf(samples[count - 2]!) + 1)), `${count} in hand`).toBeLessThan(0.4)
    }
    expect(sharpest(drawnTo(drawn(samples), null).points)).toBeLessThan(0.4)
  })
  test('has no corner in the stroke of lxorb/orden-issues#2247', () => {
    expect(sharpest(REPORTED)).toBeGreaterThan(0.8)
    expect(sharpest(drawnTo(drawn(REPORTED), null).points)).toBeLessThan(0.2)
  })
  test('is kept as it was shown', () => {
    for (const samples of [REPORTED, round(50), round(90), round(5)]) {
      const stroke = drawnTo(drawn(samples), null)
      const [shown, kept] = [outlineOf(stroke), outlineOf(tidied(stroke, 1))]
      expect(away(shown, kept)).toBeLessThan(0.5)
      expect(away(kept, shown)).toBeLessThan(0.5)
    }
  })
  test('goes through every sample, whichever events brought them', () => {
    const [first, ...rest] = REPORTED
    const whole = drawnOn(begun(first!), rest)
    const single = rest.reduce((one, sample) => drawnOn(one, [sample]), begun(first!))
    expect(single).toEqual(whole)
    for (const sample of REPORTED) expect(whole.stroke.points).toContain(sample)
  })
  test('is the samples themselves where the hand was slow, so a corner drawn is a corner kept', () => {
    const corner = [
      ...Array.from({ length: 30 }, (_one, index) => at(index, 0)),
      ...Array.from({ length: 30 }, (_one, index) => at(29, index + 1)),
    ]
    const stroke = drawnTo(drawn(corner), null)
    expect(stroke.points).toEqual(corner)
    expect(sharpest(tidied(stroke, 1).points)).toBeCloseTo(Math.PI / 2, 5)
  })
  test('ends where the hand lifted, and where the last sample was when nobody saw it lift', () => {
    const one = drawn(REPORTED)
    expect(drawnTo(one, { x: 170, y: 238 }).points.at(-1)).toMatchObject({ x: 170, y: 238, pressure: 0.5 })
    expect(drawnTo(one, null).points.at(-1)).toBe(REPORTED.at(-1))
  })
  test('presses harder where the hand stands still, and does not grow', () => {
    const one = drawn([at(0, 0, 0.1), at(0, 0, 0.7), at(0, 0, 0.3)])
    expect(one.stroke.points).toEqual([at(0, 0, 0.7)])
  })
})
