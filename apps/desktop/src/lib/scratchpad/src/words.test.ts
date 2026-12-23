import { describe, expect, test } from 'vitest'
import { joined } from './words'

describe('a thought put on the end', () => {
  test('is one blank line under what was there, however it ended', () => {
    expect(joined('a number to call', 'the answer')).toBe('a number to call\n\nthe answer\n')
    expect(joined('a number to call\n', 'the answer')).toBe('a number to call\n\nthe answer\n')
    expect(joined('a number to call\n\n\n\n', 'the answer\n')).toBe('a number to call\n\nthe answer\n')
  })
  test('is the whole of an empty scratchpad, and nothing is nothing', () => {
    expect(joined('', '  the answer  ')).toBe('the answer\n')
    expect(joined('\n\n', 'the answer')).toBe('the answer\n')
    expect(joined('kept', '   ')).toBe('kept')
  })
})
