import { describe, expect, test } from 'vitest'
import { GEIST_FACES } from './geist'

describe('Geist, the face the interface names first', () => {
  test('ships with every app as one variable face per script, so no device falls back to its own sans', () => {
    expect(GEIST_FACES).toHaveLength(3)
    for (const one of GEIST_FACES) {
      expect(one.family).toBe('Geist')
      expect(one.held.weight).toBe('100 900')
      expect(one.source).toMatch(/^url\(.+geist-[a-z-]+-wght-normal\.woff2.*\) format\('woff2'\)$/)
    }
    expect(GEIST_FACES.map((one) => one.held.unicodeRange).join(',')).toMatch(
      /U\+0000-00FF.*U\+0100-02BA.*U\+0400-045F/,
    )
  })
})
