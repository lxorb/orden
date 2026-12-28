import { describe, expect, test } from 'vitest'
import { growth, GROWS_AT_MOST } from '../../../../../../scripts/growth'
import { anchorAt, anchored, Heights } from '../src/api'

describe('heights', () => {
  test('tops, totals and the row at a height are those of adding the rows up, rows of no height and measured ones too', () => {
    let last = 7
    const below = (most: number) => (last = (last * 16_807) % 2_147_483_647) % most
    for (let round = 0; round < 200; round++) {
      const rows = Array.from({ length: 1 + below(40) }, () => below(4) * 10)
      const list = new Heights(rows.length, (at) => rows[at] ?? 0)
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
    const list = new Heights(100, () => 20)
    expect(list.span(400, 200, 0)).toEqual({ first: 20, last: 30, above: 400, below: 1380 })
    expect(list.span(400, 200, 100)).toEqual({ first: 15, last: 35, above: 300, below: 1280 })
    expect(list.span(0, 200, 100)).toEqual({ first: 0, last: 15, above: 0, below: 1680 })
    expect(list.span(1900, 200, 100)).toEqual({ first: 90, last: 99, above: 1800, below: 0 })
    expect(new Heights(0, () => 0).span(0, 200, 100)).toEqual({ first: 0, last: -1, above: 0, below: 0 })
  })
  test('a row set and found costs no more for a longer chat', () => {
    const walked = (count: number) => {
      const list = new Heights(count, (at) => 20 + (at % 7))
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
  const of = (...rows: number[]) => new Heights(rows.length, (at) => rows[at] ?? 0)
  test('history arriving above keeps the row being read where it was', () => {
    const keys = ['c', 'd', 'e']
    const anchor = { key: 'd', offset: -10 }
    expect(anchorAt(of(30, 30, 30), keys, 40)).toEqual(anchor)
    expect(anchored(of(25, 25, 30, 30, 30), ['a', 'b', ...keys], anchor)).toBe(90)
  })
  test('a row that went leaves the scroll alone', () => {
    expect(anchored(of(10), ['x'], { key: 'gone', offset: 0 })).toBeNull()
    expect(anchorAt(of(), [], 0)).toBeNull()
  })
})
