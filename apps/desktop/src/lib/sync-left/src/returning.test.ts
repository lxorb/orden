import { describe, expect, test } from 'vitest'
import { apartName } from './returning'

describe('a space kept separate', () => {
  test('takes the first number nobody has', () => {
    expect(apartName('Notes', new Set(['Notes']))).toBe('Notes 2')
    expect(apartName('Notes', new Set(['Notes', 'Notes 2', 'Notes 3']))).toBe('Notes 4')
  })
})
