import { beforeEach, describe, expect, test } from 'vitest'

const seeded = await import('../src/api')
beforeEach(() => {
  localStorage.clear()
})
describe('whether the welcome notes were written', () => {
  test('is no until marked, and yes after', () => {
    expect(seeded.wasSeeded()).toBe(false)
    seeded.markSeeded()
    expect(seeded.wasSeeded()).toBe(true)
  })
})
describe('the space the welcome notes went into', () => {
  test('is kept until forgotten', () => {
    expect(seeded.seedSpaceRoot()).toBeNull()
    seeded.markSeedSpace('/Welcome')
    expect(seeded.seedSpaceRoot()).toBe('/Welcome')
    seeded.forgetSeedSpace()
    expect(seeded.seedSpaceRoot()).toBeNull()
  })
})
