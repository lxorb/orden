import { describe, expect, test } from 'vitest'
import { bezier, claims, easeOut } from '../src/push'

describe('the phone push', () => {
  test('eases like the ease-out token, ending where it starts and stops', () => {
    expect(easeOut(0)).toBe(0)
    expect(easeOut(1)).toBe(1)
    expect(easeOut(0.5)).toBeGreaterThan(0.85)
    const linear = bezier(0.25, 0.25, 0.75, 0.75)
    expect(linear(0.3)).toBeCloseTo(0.3, 3)
  })
  test('claims a sideways drag and leaves an upright one to scrolling', () => {
    expect(claims(4, 2)).toBeNull()
    expect(claims(20, 5)).toBe('swipe')
    expect(claims(5, 20)).toBe('scroll')
    expect(claims(-20, 3)).toBeNull()
  })
})
