import { describe, expect, test } from 'vitest'

const { DEFAULTS, KEEP_MONTH, modes, WIDTHS } = await import('../src/api')
describe('the modes', () => {
  test('start at their defaults on a device that kept none', () => {
    expect(modes.width).toBe(DEFAULTS.width)
    expect(modes.conflicts).toBe(DEFAULTS.conflicts)
    expect(modes.keepVersions).toBe(KEEP_MONTH)
    expect(WIDTHS).toContain(DEFAULTS.width)
  })
})
