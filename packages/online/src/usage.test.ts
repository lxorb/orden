import { describe, expect, it } from 'vitest'
import { FREE, monthOf, near, NONE, resetAt, shares, spend, usedOf } from './usage'

const HOUR = 3600
const GB = 1e9
const AN_HOUR = { awakeS: HOUR, cpuS: 450, memGibS: 2 * HOUR, diskGbS: 8 * HOUR, egressBytes: GB }
describe('spend', () => {
  it('is nothing for nothing', () => {
    expect(spend(NONE)).toBe(0)
  })
  it('prices an awake hour of the small machine with its CPU busy a quarter of it', () => {
    expect(spend({ ...AN_HOUR, egressBytes: 0 })).toBeCloseTo(0.018 + 0.002 + 0.009 + 0.0058, 3)
  })
  it('prices egress by the gigabyte', () => {
    expect(spend({ ...NONE, egressBytes: 40 * GB })).toBeCloseTo(1)
  })
  it('grows with every field', () => {
    for (const key of Object.keys(AN_HOUR) as (keyof typeof AN_HOUR)[]) {
      expect(spend({ ...AN_HOUR, [key]: AN_HOUR[key] * 2 })).toBeGreaterThan(spend(AN_HOUR))
    }
  })
})
describe('the meter', () => {
  it('reads usage as the allowance it is counted against', () => {
    expect(usedOf(AN_HOUR, 7)).toEqual({ awakeS: HOUR, cpuS: 450, homeBytes: 7, egressBytes: GB })
  })
  it('gives each bar its share, never past full', () => {
    const used = { awakeS: 10 * HOUR, cpuS: 0, homeBytes: 10 * GB, egressBytes: 5 * GB }
    expect(shares(used, FREE)).toEqual({ awakeS: 0.5, cpuS: 0, homeBytes: 1, egressBytes: 0.25 })
  })
  it('calls a bar with no allowance full', () => {
    expect(shares(usedOf(NONE, 0), usedOf(NONE, 0)).awakeS).toBe(1)
  })
  it('turns amber at 80% of the hours', () => {
    expect(near(usedOf({ ...NONE, awakeS: 16 * HOUR - 1 }, 0), FREE)).toBe(false)
    expect(near(usedOf({ ...NONE, awakeS: 16 * HOUR }, 0), FREE)).toBe(true)
  })
})
describe('the month', () => {
  it('is keyed by the UTC calendar month', () => {
    expect(monthOf(Date.UTC(2026, 9, 5, 12))).toBe('2026-10')
    expect(monthOf(Date.UTC(2026, 0, 1))).toBe('2026-01')
    expect(monthOf(Date.UTC(2026, 11, 31, 23, 59, 59, 999))).toBe('2026-12')
  })
  it('resets at the first moment of the next month, December into January', () => {
    expect(resetAt(Date.UTC(2026, 9, 5))).toBe(Date.UTC(2026, 10, 1))
    expect(resetAt(Date.UTC(2026, 11, 31, 23))).toBe(Date.UTC(2027, 0, 1))
    expect(monthOf(resetAt(Date.UTC(2026, 9, 5)))).toBe('2026-11')
  })
})
