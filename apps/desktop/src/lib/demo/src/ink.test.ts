import { expect, test } from 'vitest'
import { inkAt, pointsAlong } from './ink'

const PAGE = { x: 0, y: 0, width: 612, height: 792 }
const PERIOD = 22000
const FRAME = 1000 / 60
const shown = Array.from({ length: Math.ceil(PERIOD / FRAME) + 1 }, (_, one) =>
  inkAt(((one * FRAME) / PERIOD) % 1, PAGE, '#000'),
)
const gap = (one: { x: number; y: number }, other: { x: number; y: number }) =>
  Math.hypot(other.x - one.x, other.y - one.y)
const steps = shown.slice(1).map((one, at) => gap(shown[at]?.tip ?? one.tip, one.tip))

test('the pen never jumps, starts or stops dead from one frame to the next', () => {
  expect(Math.max(...steps)).toBeLessThan(14)
  const kicks = steps.slice(1).map((one, at) => Math.abs(one - (steps[at] ?? one)))
  expect(Math.max(...kicks)).toBeLessThan(3)
})

test('while drawing, the stroke ends where the pen is and grows evenly every frame', () => {
  let drawn = 0
  for (const [at, one] of shown.entries()) {
    if (!one.drawing) continue
    drawn += 1
    const end = one.strokes.at(-1)?.points.at(-1)
    expect(end && gap(end, one.tip)).toBe(0)
    const step = steps[at - 1] ?? 0
    const before = steps[at - 2] ?? 0
    if (shown[at - 1]?.drawing && step > 1 && before > 1)
      expect(Math.max(step, before) / Math.min(step, before)).toBeLessThan(1.6)
  }
  expect(drawn).toBeGreaterThan(400)
})

test('a stroke being drawn ends exactly where its path has reached, between its points too', () => {
  const path = (k: number) => ({ x: 100 * k, y: 0 })
  for (const until of [0, 0.004, 0.25, 0.2531, 0.999, 1]) {
    const points = pointsAlong(path, until, 90, 0.5, 8)
    expect(points.at(-1)?.x).toBeCloseTo(100 * until)
    expect(points.length).toBeGreaterThanOrEqual(2)
  }
})
