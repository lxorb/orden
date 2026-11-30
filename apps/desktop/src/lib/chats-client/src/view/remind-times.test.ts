import { describe, expect, test } from 'vitest'
import { atOf, remindTimes } from './remind-times'

const MINUTE = 60_000
const at = (...parts: [number, number, number, number, number]) => new Date(...parts)
describe('the times a reminder offers', () => {
  test('are half an hour, an hour and three hours on, then nine the next morning and nine on Monday', () => {
    const wednesday = at(2026, 11, 2, 15, 20)
    const times = remindTimes(wednesday)
    expect(times.map((one) => one.label)).toEqual([
      'In 30 min',
      'In 1 hour',
      'In 3 hours',
      'Tomorrow at 9:00',
      'Monday at 9:00',
    ])
    expect(times.map((one) => one.at)).toEqual([
      wednesday.getTime() + 30 * MINUTE,
      wednesday.getTime() + 60 * MINUTE,
      wednesday.getTime() + 180 * MINUTE,
      at(2026, 11, 3, 9, 0).getTime(),
      at(2026, 11, 7, 9, 0).getTime(),
    ])
  })
  test('on a Sunday or a Monday, Monday is the next one, never today', () => {
    expect(remindTimes(at(2026, 11, 6, 8, 0))[4]?.at).toBe(at(2026, 11, 7, 9, 0).getTime())
    expect(remindTimes(at(2026, 11, 7, 8, 0))[4]?.at).toBe(at(2026, 11, 14, 9, 0).getTime())
  })
  test('across a month end, tomorrow is the first of the next', () => {
    expect(remindTimes(at(2026, 10, 30, 22, 0))[3]?.at).toBe(at(2026, 11, 1, 9, 0).getTime())
  })
})
describe('a chosen day and time', () => {
  test('is that moment in local time, and nothing when either is not well formed', () => {
    expect(atOf('2026-12-24', '18:30')).toBe(at(2026, 11, 24, 18, 30).getTime())
    expect(atOf('', '18:30')).toBeNull()
    expect(atOf('2026-12-24', 'six')).toBeNull()
  })
})
