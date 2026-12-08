import { describe, expect, test } from 'vitest'
import { chooseWeekStart } from '../../../week/src/api'
import { dayIso, holdsToday, isoDay, rangeOf, spanOf, steppedRange, titleOf, withinRange } from './range'

const day = (date: number, month = 10, year = 2026) => new Date(year, month, date).getTime()
const TODAY = day(20)
chooseWeekStart(1)
describe('the custom range of the stats', () => {
  test('reads and writes a day as the date field says it, in local time', () => {
    expect(dayIso(day(5))).toBe('2026-11-05')
    expect(isoDay('2026-11-05')).toBe(day(5))
    expect(isoDay('5 Nov')).toBe(null)
  })
  test('never ends before it starts, never reaches past today, and follows the bound just moved', () => {
    expect(withinRange({ kind: 'custom', from: day(3), to: day(9) }, 'to', day(20))).toEqual({
      kind: 'custom',
      from: day(3),
      to: day(9),
    })
    expect(withinRange({ kind: 'custom', from: day(12), to: day(9) }, 'from', day(20)).to).toBe(day(12))
    expect(withinRange({ kind: 'custom', from: day(12), to: day(9) }, 'to', day(20)).from).toBe(day(9))
    expect(withinRange({ kind: 'custom', from: day(3), to: day(25) }, 'to', day(20)).to).toBe(day(20))
  })
})
describe('the ranges of the stats, as the desktop tab has them', () => {
  test('span a day, a week from Monday, a month, a whole year, or the custom days with the last one in', () => {
    expect(spanOf({ kind: 'day', at: null }, TODAY)).toEqual([TODAY, day(21)])
    expect(spanOf({ kind: 'week', at: null }, TODAY)).toEqual([day(16), day(23)])
    expect(spanOf({ kind: 'month', at: null }, TODAY)).toEqual([day(1), day(1, 11)])
    expect(spanOf({ kind: 'year', at: null }, TODAY)).toEqual([day(1, 0), day(1, 0, 2027)])
    expect(spanOf({ kind: 'year', at: day(9, 3, 2025) }, TODAY)).toEqual([day(1, 0, 2025), day(1, 0, 2026)])
    expect(spanOf({ kind: 'custom', from: day(3), to: day(9) }, TODAY)).toEqual([day(3), day(10)])
  })
  test('step back and forth a whole range at a time, come home to today, and never step into the future', () => {
    const year = steppedRange({ kind: 'year', at: null }, -1, TODAY)
    expect(spanOf(year, TODAY)).toEqual([day(1, 0, 2025), day(1, 0, 2026)])
    expect(holdsToday(year, TODAY)).toBe(false)
    expect(steppedRange(year, 1, TODAY)).toEqual({ kind: 'year', at: null })
    expect(steppedRange({ kind: 'year', at: null }, 1, TODAY)).toEqual({ kind: 'year', at: null })
    expect(spanOf(steppedRange({ kind: 'month', at: null }, -1, TODAY), TODAY)).toEqual([day(1, 9), day(1)])
    expect(spanOf(steppedRange({ kind: 'week', at: null }, -1, TODAY), TODAY)).toEqual([day(9), day(16)])
    expect(steppedRange({ kind: 'day', at: day(19) }, 1, TODAY)).toEqual({ kind: 'day', at: null })
    expect(steppedRange({ kind: 'custom', from: day(3), to: day(9) }, -1, TODAY)).toEqual({
      kind: 'custom',
      from: day(27, 9),
      to: day(2),
    })
    expect(steppedRange({ kind: 'custom', from: day(10), to: day(16) }, 1, TODAY)).toEqual({
      kind: 'custom',
      from: day(14),
      to: TODAY,
    })
  })
  test('keep the days in sight when another range is picked', () => {
    const lastYear = { kind: 'year', at: day(1, 0, 2025) } as const
    expect(spanOf(rangeOf('month', { kind: 'week', at: day(2, 1) }, TODAY), TODAY)).toEqual([day(1, 1), day(1, 2)])
    expect(rangeOf('year', { kind: 'day', at: null }, TODAY)).toEqual({ kind: 'year', at: null })
    expect(rangeOf('custom', { kind: 'day', at: null }, TODAY)).toEqual({ kind: 'custom', from: day(14), to: TODAY })
    expect(rangeOf('custom', lastYear, TODAY)).toEqual({
      kind: 'custom',
      from: day(25, 11, 2025),
      to: day(31, 11, 2025),
    })
    expect(rangeOf('year', lastYear, TODAY)).toBe(lastYear)
  })
  test('name today and yesterday in words, and a year by its number', () => {
    expect(titleOf({ kind: 'day', at: null }, TODAY)).toBe('Today')
    expect(titleOf({ kind: 'day', at: day(19) }, TODAY)).toBe('Yesterday')
    expect(titleOf({ kind: 'year', at: day(5, 5, 2025) }, TODAY)).toBe('2025')
  })
})
