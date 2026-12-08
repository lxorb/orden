import { beforeEach, describe, expect, test } from 'vitest'
import { chooseWeekStart } from '../../week/src/api'
import { clearsAt } from './clears'

const NOW = new Date(2026, 9, 7, 14, 20)
beforeEach(() => chooseWeekStart(1))
describe('when a status clears', () => {
  test('after a stretch of time, counted from now', () => {
    expect(clearsAt('30m', NOW)).toBe(NOW.getTime() + 30 * 60_000)
    expect(clearsAt('1h', NOW)).toBe(NOW.getTime() + 60 * 60_000)
    expect(clearsAt('4h', NOW)).toBe(NOW.getTime() + 4 * 60 * 60_000)
  })
  test('today, at the midnight that ends it', () => {
    expect(clearsAt('today', NOW)).toBe(new Date(2026, 9, 8).getTime())
  })
  test('this week, at the midnight the next week starts', () => {
    expect(clearsAt('week', NOW)).toBe(new Date(2026, 9, 12).getTime())
    expect(clearsAt('week', new Date(2026, 9, 11, 9))).toBe(new Date(2026, 9, 12).getTime())
    chooseWeekStart(0)
    expect(clearsAt('week', NOW)).toBe(new Date(2026, 9, 11).getTime())
    expect(clearsAt('week', new Date(2026, 9, 11, 9))).toBe(new Date(2026, 9, 18).getTime())
  })
  test('never, when asked not to', () => {
    expect(clearsAt('never', NOW)).toBeNull()
  })
})
