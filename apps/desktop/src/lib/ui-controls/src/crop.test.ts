import { describe, expect, test } from 'vitest'
import {
  type CropBox,
  gripAt,
  middleBox,
  MOST_ZOOM,
  movedBox,
  resizedBox,
  wheeledZoom,
  zoomedBox,
  zoomOf,
} from './crop'

const WIDE = { width: 1200, height: 800 }
const SQUARE = { width: 800, height: 800 }
const MIDDLE = { x: 0.5, y: 0.5 }
const box = (left: number, top: number, width: number, height: number): CropBox => ({ left, top, width, height })
describe('the frame over a picture', () => {
  test('starts as large as its shape allows, in the middle', () => {
    expect(middleBox(WIDE, 1)).toEqual(box(200, 0, 800, 800))
    expect(middleBox(WIDE, 16 / 9)).toEqual(box(0, 62.5, 1200, 675))
  })
  test('is moved whole, and stops at the edges of the picture', () => {
    expect(movedBox(box(200, 0, 800, 800), { x: 100, y: 50 }, WIDE)).toEqual(box(300, 0, 800, 800))
    expect(movedBox(box(200, 0, 800, 800), { x: -999, y: 0 }, WIDE)).toEqual(box(0, 0, 800, 800))
    expect(movedBox(box(0, 0, 100, 100), { x: 9999, y: 9999 }, WIDE)).toEqual(box(1100, 700, 100, 100))
  })
  const free = { ratio: null, least: 20 }
  test('gives way at the edge or corner that is pulled, and nowhere else', () => {
    const start = box(100, 100, 400, 200)
    expect(resizedBox(start, { x: 1, y: 0 }, { x: 50, y: 70 }, WIDE, free)).toEqual(box(100, 100, 450, 200))
    expect(resizedBox(start, { x: -1, y: -1 }, { x: 50, y: 60 }, WIDE, free)).toEqual(box(150, 160, 350, 140))
  })
  test('neither leaves the picture nor turns inside out', () => {
    const start = box(100, 100, 400, 200)
    expect(resizedBox(start, { x: 1, y: 1 }, { x: 5000, y: 5000 }, WIDE, free)).toEqual(box(100, 100, 1100, 700))
    expect(resizedBox(start, { x: -1, y: 0 }, { x: 5000, y: 0 }, WIDE, free)).toEqual(box(480, 100, 20, 200))
  })
  test('keeps a chosen shape from every edge and corner, inside the picture', () => {
    for (const ratio of [1, 4 / 3, 16 / 9])
      for (const x of [-1, 0, 1] as const)
        for (const y of [-1, 0, 1] as const)
          for (const by of [-900, -60, 40, 900]) {
            if (!x && !y) continue
            const made = resizedBox(middleBox(WIDE, ratio), { x, y }, { x: by, y: by }, WIDE, { ratio, least: 20 })
            expect(made.width / made.height).toBeCloseTo(ratio, 8)
            expect(Math.min(made.left, made.top)).toBeGreaterThanOrEqual(-1e-9)
            expect(made.left + made.width).toBeLessThanOrEqual(WIDE.width + 1e-9)
            expect(made.top + made.height).toBeLessThanOrEqual(WIDE.height + 1e-9)
            expect(Math.min(made.width, made.height)).toBeGreaterThanOrEqual(20 - 1e-9)
          }
  })
  test('is taken by an edge, a corner or its middle, and not from outside', () => {
    const at = (x: number, y: number) => gripAt({ x, y }, box(100, 100, 200, 100), 12)
    expect(at(95, 150)).toEqual({ x: -1, y: 0 })
    expect(at(301, 205)).toEqual({ x: 1, y: 1 })
    expect(at(200, 150)).toEqual({ x: 0, y: 0 })
    expect(at(80, 150)).toBeNull()
    expect(gripAt({ x: 105, y: 105 }, box(100, 100, 9, 9), 12)).toEqual({ x: 0, y: 0 })
  })
})
describe('the avatar sheet’s zoom', () => {
  test('keeps what is under the pointer where it was', () => {
    const before = middleBox(SQUARE, 1)
    const at = { x: 0.75, y: 0.25 }
    const after = zoomedBox(before, 2, at, SQUARE)
    const under = (one: CropBox) => [one.left + at.x * one.width, one.top + at.y * one.height]
    expect(zoomOf(after, SQUARE)).toBe(2)
    expect(under(after)).toEqual(under(before))
  })
  test('stays between zoom 1 and its most', () => {
    expect(zoomOf(zoomedBox(middleBox(SQUARE, 1), 0.2, MIDDLE, SQUARE), SQUARE)).toBe(1)
    expect(zoomedBox(middleBox(SQUARE, 1), 99, MIDDLE, SQUARE)).toEqual(box(300, 300, 200, 200))
    expect(MOST_ZOOM).toBe(4)
  })
  test('never leaves a corner of the window uncovered when it zooms back out', () => {
    expect(zoomedBox(box(1000, 600, 200, 200), 1, MIDDLE, WIDE)).toEqual(box(400, 0, 800, 800))
  })
  test('zooms as far for a wheel counted in lines, as Firefox counts one, as for pixels', () => {
    expect(wheeledZoom(1, { deltaY: -3, deltaMode: 1 })).toBeCloseTo(wheeledZoom(1, { deltaY: -120, deltaMode: 0 }), 10)
    expect(wheeledZoom(1, { deltaY: -120, deltaMode: 0 })).toBeGreaterThan(1.3)
  })
})
