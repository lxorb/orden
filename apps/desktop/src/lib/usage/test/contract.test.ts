import { describe, expect, test } from 'vitest'
import { changed, ran, stepped, usageChoice, watchUsage } from '../src/api'

describe('the module stands on its own', () => {
  test('the api loads with nothing watched or sent, and every call is there', () => {
    for (const one of [changed, ran, stepped, watchUsage]) expect(typeof one).toBe('function')
    expect(typeof usageChoice.helping).toBe('boolean')
  })
})
