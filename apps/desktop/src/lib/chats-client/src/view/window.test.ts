import { describe, expect, test } from 'vitest'
import { growth, GROWS_AT_MOST } from '../../../../../../../scripts/growth'
import { random } from '../test-account'
import { anchorAt, anchored, Heights } from './window'

describe('heights', () => {
  test('tops, totals and the row at a height are those of adding the rows up, rows of no height and measured ones too', () => {
    const next = random(7)
    const below = (most: number) => Math.floor(next() * most)
    for (let round = 0; round < 200; round++) {
      const rows = Array.from({ length: 1 + below(40) }, () => below(4) * 10)
      const list = new Heights(rows)
      for (let measured = 0; measured < 5; measured++) {
        const index = below(rows.length)
        const height = below(5) * 10
        expect(list.set(index, height)).toBe(height - (rows[index] ?? 0))
        rows[index] = height
      }
      const top = (index: number) => rows.slice(0, index).reduce((sum, one) => sum + one, 0)
      expect(rows.map((_, index) => list.top(index))).toEqual(rows.map((_, index) => top(index)))
      expect(list.total).toBe(top(rows.length))
      const y = below(list.total + 20) - 10
      const drawnThere = rows.findIndex((one, index) => top(index) <= y && y < top(index) + one)
      expect(list.at(y)).toBe(drawnThere >= 0 ? drawnThere : y <= 0 ? 0 : rows.length - 1)
    }
  })
  test('a span covers what is on screen and the overscan either side', () => {
    const list = new Heights(Array.from({ length: 100 }, () => 20))
    expect(list.span(400, 200, 0)).toEqual({ from: 20, to: 31 })
    expect(list.span(400, 200, 100)).toEqual({ from: 15, to: 36 })
    expect(list.span(0, 200, 100)).toEqual({ from: 0, to: 16 })
    expect(list.span(1900, 200, 100)).toEqual({ from: 90, to: 100 })
    expect(new Heights([]).span(0, 200, 100)).toEqual({ from: 0, to: 0 })
  })
  test('a row set and found costs no more for a longer chat', () => {
    const walked = (count: number) => {
      const list = new Heights(Array.from({ length: count }, (_, i) => 20 + (i % 7)))
      for (let i = 0; i < count; i++) {
        const row = (i * 7919) % count
        list.set(row, 40)
        if (list.at(list.top(row)) !== row) throw new Error(`row ${row} lost`)
      }
    }
    expect(growth(walked, 10_000)).toBeLessThan(GROWS_AT_MOST)
  })
})
describe('the anchor', () => {
  test('history arriving above keeps the row being read where it was', () => {
    const keys = ['c', 'd', 'e']
    const anchor = anchorAt(new Heights([30, 30, 30]), keys, 40)
    expect(anchor).toEqual({ key: 'd', offset: -10 })
    expect(anchored(new Heights([25, 25, 30, 30, 30]), ['a', 'b', ...keys], anchor)).toBe(90)
  })
  test('a row that went leaves the scroll alone', () => {
    expect(anchored(new Heights([10]), ['x'], { key: 'gone', offset: 0 })).toBeNull()
    expect(anchorAt(new Heights([]), [], 0)).toBeNull()
  })
})
