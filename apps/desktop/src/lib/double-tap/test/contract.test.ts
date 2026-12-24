import { describe, expect, test } from 'vitest'
import { tapOf, writeTap } from '../src/api'

describe('a double tap as a key', () => {
  test.each([
    ['Shift', 'win', 'Shift Shift'],
    ['Alt', 'linux', 'Alt Alt'],
    ['Control', 'win', 'Mod Mod'],
    ['Control', 'linux', 'Mod Mod'],
    ['Control', 'mac', 'Ctrl Ctrl'],
    ['Meta', 'mac', 'Mod Mod'],
  ] as const)('%s on %s is written %s, and read back', (key, platform, text) => {
    expect(writeTap(key, platform)).toBe(text)
    expect(tapOf(text, platform)).toBe(key)
    expect(tapOf(text.toLowerCase().replace(' ', '  '), platform)).toBe(key)
  })
  test.each(['Shift', 'Mod-p', 'Shift Alt', 'Shift Shift Shift', 'a a'])('%s is none', (text) => {
    expect(tapOf(text, 'win')).toBeNull()
  })
})
