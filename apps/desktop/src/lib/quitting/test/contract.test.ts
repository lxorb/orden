import { describe, expect, test } from 'vitest'
import { hasTray, holdToQuit, holding, quitAsked, residency } from '../src/api'

describe('the module stands on its own', () => {
  test('quits and says to hold the key through doors, and keeps the tray choice', () => {
    for (const one of [quitAsked, holdToQuit]) expect(typeof one).toBe('function')
    expect(holding.shown).toBe(false)
    expect(typeof hasTray).toBe('boolean')
    expect(typeof residency.apply).toBe('function')
  })
})
