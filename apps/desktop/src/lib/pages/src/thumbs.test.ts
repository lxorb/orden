import { describe, expect, test } from 'vitest'
import type { InkStroke, PageNode } from '@orden/markdown/canvas'
import { sameSheet, sheetDrawn, shelvesOf, thumbSize } from './thumbs'

const A4 = { width: 794, height: 1123 }
const WIDE = { width: 1123, height: 794 }
const SHELF = { least: 88, gap: 8, edge: 1 }
describe('the page list of a long notebook', () => {
  test('lays its thumbnails out as the grid does, two to a row in a sidebar', () => {
    const shelves = shelvesOf([A4, WIDE, WIDE, WIDE, A4], 192, SHELF)
    expect(shelves.columns).toBe(2)
    const tall = 90 * (1123 / 794) + 2
    const flat = 90 * (794 / 1123) + 2
    expect(shelves.heightOf(0)).toBeCloseTo(tall + 8)
    expect(shelves.heightOf(1)).toBeCloseTo(flat + 8)
    expect(shelves.heightOf(2)).toBeCloseTo(tall + 8)
  })
  test('keeps every page on its own row of the grid where the list is narrow', () => {
    expect(shelvesOf([A4, A4, A4], 60, SHELF).columns).toBe(1)
  })
})
describe('a page thumbnail drawn again', () => {
  const page = (id: string, y: number): PageNode => ({
    id,
    type: 'page',
    x: 0,
    y,
    width: 794,
    height: 1123,
    paper: 'a4',
    pattern: 'blank',
  })
  const stroke = (id: string, y: number): InkStroke => ({
    id,
    tool: 'pen',
    color: 'ink',
    size: 3,
    points: [
      { x: 100, y, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 },
      { x: 140, y: y + 10, pressure: 0.5, tiltX: 0, tiltY: 0, t: 8 },
    ],
  })
  const palette = {}
  const one = page('one', 0)
  const two = page('two', 1200)
  const ink = [stroke('a', 100), stroke('b', 1300), stroke('c', 500)]
  test('is the same sheet when only another page was written on', () => {
    const more = [...ink, stroke('d', 1500)]
    expect(sameSheet(sheetDrawn(one, ink, palette), sheetDrawn(one, more, palette))).toBe(true)
    expect(sameSheet(sheetDrawn(two, ink, palette), sheetDrawn(two, more, palette))).toBe(false)
  })
  test('and another sheet when a stroke on it is rubbed out, moved or recoloured', () => {
    const drawn = sheetDrawn(one, ink, palette)
    expect(sameSheet(drawn, sheetDrawn(one, [ink[1]!, ink[2]!], palette))).toBe(false)
    expect(sameSheet(drawn, sheetDrawn(one, [stroke('a', 140), ink[1]!, ink[2]!], palette))).toBe(false)
    expect(sameSheet(drawn, sheetDrawn(one, ink, { ink: '#fff' }))).toBe(false)
  })
  test('and another sheet when the page itself moved or changed its paper', () => {
    const drawn = sheetDrawn(one, ink, palette)
    expect(sameSheet(drawn, sheetDrawn({ ...one, y: 20 }, ink, palette))).toBe(false)
    expect(sameSheet(drawn, sheetDrawn({ ...one, file: 'X.pdf', page: 2 }, ink, palette))).toBe(false)
  })
})
describe('the thumbnail of a page', () => {
  test('is drawn at the sharpness asked for when the page is of usual size', () => {
    expect(thumbSize(A4, 104, 2)).toMatchObject({ ratio: 2, width: 208, height: 294 })
  })
  test('of an endless page stays within what a canvas can hold, shrunk in proportion', () => {
    for (const height of [125_000, 200_000, 1_000_000, 10_000_000]) {
      const size = thumbSize({ width: 794, height }, 104, 2)
      expect(size.height).toBeLessThanOrEqual(16384)
      expect(size.width).toBeGreaterThanOrEqual(1)
      expect(size.tall).toBeCloseTo((height * 104) / 794)
      expect(size.height / size.ratio).toBeCloseTo(size.tall, 0)
      if (size.width > 4) expect(size.height / size.width).toBeCloseTo(height / 794, -1)
    }
  })
  test('of a page wider than it is tall keeps its width in bounds too', () => {
    const size = thumbSize({ width: 1, height: 1 }, 40_000, 2)
    expect(size.width).toBeLessThanOrEqual(16384)
  })
})
