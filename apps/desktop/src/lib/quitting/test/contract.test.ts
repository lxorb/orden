import { describe, expect, test } from 'vitest'
import { hasTray, holdToQuit, holding, residency } from '../src/api'

describe('the module stands on its own', () => {
  test('says to hold the key through a door, and keeps the tray choice', () => {
    expect(typeof holdToQuit).toBe('function')
    expect(holding.shown).toBe(false)
    expect(typeof hasTray).toBe('boolean')
    expect(typeof residency.apply).toBe('function')
  })
})
