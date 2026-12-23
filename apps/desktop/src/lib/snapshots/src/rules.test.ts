import { describe, expect, test } from 'vitest'
import { DEFAULT_DAYS, DEFAULT_MINUTES, keepDays, snapshotMinutes } from './rules'

describe('the settings', () => {
  test('take one of the choices, and nothing else', () => {
    expect(snapshotMinutes(1)).toBe(1)
    expect(snapshotMinutes(0)).toBe(0)
    expect(snapshotMinutes(7)).toBe(DEFAULT_MINUTES)
    expect(snapshotMinutes('5')).toBe(DEFAULT_MINUTES)
    expect(snapshotMinutes(undefined)).toBe(DEFAULT_MINUTES)
    expect(keepDays(30)).toBe(30)
    expect(keepDays(3)).toBe(DEFAULT_DAYS)
    expect(keepDays(null)).toBe(DEFAULT_DAYS)
  })
})
