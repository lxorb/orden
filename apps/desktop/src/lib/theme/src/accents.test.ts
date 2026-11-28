import { describe, expect, test } from 'vitest'
import { accentColour, ACCENTS, contrastOf, inkOn } from './accents'

describe('the ink on a face of an accent (#2286)', () => {
  test('reads at 4.5 to 1 on every accent, dark and light', () => {
    for (const accent of ACCENTS) {
      for (const scheme of ['dark', 'light'] as const) {
        const fill = accentColour(accent.id, scheme)
        expect(contrastOf(inkOn(fill), fill), `${accent.id} ${scheme}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
  test('is white on a dark fill and dark on a light one', () => {
    expect(inkOn('#1b1b1b')).toBe('#ffffff')
    expect(inkOn('#f5f5f5')).toBe('#111318')
    expect(contrastOf('#ffffff', '#000000')).toBeCloseTo(21, 5)
  })
})
