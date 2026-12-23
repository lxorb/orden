import { afterEach, expect, test, vi } from 'vitest'
import { readSpec, writeSpec } from './spec'

afterEach(() => vi.unstubAllEnvs())
test.each([
  ['Europe/Zurich', 'America/Los_Angeles'],
  ['Europe/Zurich', 'Asia/Tokyo'],
  ['Asia/Tokyo', 'Europe/London'],
])('the days a tab kept in %s are the same days in %s, all year', (from, to) => {
  for (let month = 1; month <= 12; month += 1) {
    for (const date of ['01', '08', '25', '29'].slice(0, month === 2 ? 3 : 4)) {
      const day = `2026-${String(month).padStart(2, '0')}-${date}`
      const spec = { ...readSpec(''), range: 'custom' as const, from: '2026-01-01', to: day, day }
      vi.stubEnv('TZ', from)
      const text = writeSpec(spec)
      expect(readSpec(text)).toEqual(spec)
      vi.stubEnv('TZ', to)
      expect(readSpec(text)).toEqual(spec)
    }
  }
})
