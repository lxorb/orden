import { describe, expect, test } from 'vitest'
import { stands } from './status'

describe('a status', () => {
  test('stands until its moment and not at it', () => {
    expect(stands({ until: 1000 }, 999)).toBe(true)
    expect(stands({ until: 1000 }, 1000)).toBe(false)
    expect(stands({ until: null }, Number.MAX_SAFE_INTEGER)).toBe(true)
    expect(stands(null, 0)).toBe(false)
  })
})
