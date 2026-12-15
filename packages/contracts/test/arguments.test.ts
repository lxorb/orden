import { describe, expect, test } from 'vitest'
import { refusedArguments } from '../src/api'

const TOOLS = [
  { name: 'note_screenshot', inputSchema: { properties: { area: { type: 'array', items: { type: 'number' } } } } },
  { name: 'browser_fill_form', inputSchema: { properties: { fields: { type: 'array', items: { type: 'object' } } } } },
]
describe('a list is held to the kind of what it holds', () => {
  test('a list of numbers takes no words', () => {
    expect(refusedArguments(TOOLS, 'note_screenshot', { area: ['a'] })).toBe('note_screenshot takes area as a list.')
    expect(refusedArguments(TOOLS, 'note_screenshot', { area: [0, 0, 10, 10] })).toBeNull()
  })
  test('a list of objects takes no words or numbers', () => {
    expect(refusedArguments(TOOLS, 'browser_fill_form', { fields: ['a', 3] })).toBe(
      'browser_fill_form takes fields as a list.',
    )
    expect(refusedArguments(TOOLS, 'browser_fill_form', { fields: [{ ref: 'e1', value: 'x' }] })).toBeNull()
  })
})
