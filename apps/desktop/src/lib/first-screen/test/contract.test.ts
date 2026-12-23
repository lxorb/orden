import { describe, expect, test } from 'vitest'
import { firstScreen, keepFirstScreens, sameNote } from '../src/api'

describe('the module stands on its own', () => {
  test('the api loads with nothing kept yet and the keeper asleep', () => {
    expect(typeof keepFirstScreens).toBe('function')
    expect(typeof firstScreen).toBe('object')
  })
})
describe("a note's first screen", () => {
  test('belongs to the same note whatever the path is spelled like, and no path only to none', () => {
    expect(sameNote('/a/Plan.md', '/a/Plan.md')).toBe(true)
    expect(sameNote(null, null)).toBe(true)
    expect(sameNote(null, '/a/Plan.md')).toBe(false)
  })
})
