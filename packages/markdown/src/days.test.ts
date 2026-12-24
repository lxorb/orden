import { describe, expect, test } from 'vitest'
import { addDays, addMonths, civil, weekday } from './days'

describe('days of the calendar', () => {
  test('a real date and not', () => {
    expect(civil('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 })
    expect(civil('2023-02-29')).toBeNull()
    expect(civil('2026-13-01')).toBeNull()
    expect(civil('6.10.2026')).toBeNull()
  })
  test('days and months added the way Moment adds them', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29')
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29')
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28')
    expect(addMonths('2026-11-15', 2)).toBe('2027-01-15')
  })
  test('weekdays, Sunday 0', () => {
    expect(weekday('2026-10-04')).toBe(0)
    expect(weekday('2026-10-05')).toBe(1)
    expect(weekday('1970-01-01')).toBe(4)
    expect(weekday('1969-12-31')).toBe(3)
  })
})
