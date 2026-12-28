import { expect, test } from 'vitest'
import { inkAt, PAGES } from './ink'

const PAGE = { x: 0, y: 0, width: 595, height: 842 }
const FRAME = 1000 / 60
const NIB = { tool: 'fountain', color: '#000', size: 2 } as const
const shown = Array.from({ length: Math.ceil(PAGES / FRAME) + 1 }, (_, one) => inkAt((one * FRAME) % PAGES, PAGE, NIB))
const gap = (one: { x: number; y: number }, other: { x: number; y: number }) =>
  Math.hypot(other.x - one.x, other.y - one.y)
const steps = shown.slice(1).map((one, at) => gap(shown[at]?.tip ?? one.tip, one.tip))

test('the pen never jumps, starts or stops dead from one frame to the next', () => {
  expect(Math.max(...steps)).toBeLessThan(14)
  const kicks = steps.slice(1).map((one, at) => Math.abs(one - (steps[at] ?? one)))
  expect(Math.max(...kicks)).toBeLessThan(3)
})

test('the ink ends at the tip of the pen, and what it marks stays readable', () => {
  let drawn = 0
  for (const { drawing, strokes, tip } of shown) {
    if (!drawing) continue
    drawn += 1
    const end = strokes.at(-1)?.points.at(-1)
    expect(end && gap(end, tip)).toBe(0)
  }
  expect(drawn).toBeGreaterThan(200)
  const [ring] = inkAt(PAGES / 2, PAGE, NIB).strokes
  for (const { x, y } of ring?.points ?? []) {
    expect(y > 165 && y < 192).toBe(true)
    expect(x > 151.5 && x < 193.8 && y > 175 && y < 184).toBe(false)
  }
})
