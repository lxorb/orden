import { describe, expect, test } from 'vitest'
import { parseCombination, type Platform } from '../../ui-kit/src/api'
import { bothOf, wayOf } from './both'

const both = (key: string, platform: Platform, id = 'app.scratchpad') => {
  const keys = parseCombination(key, platform)
  if (!keys) throw new Error(`no key ${key}`)
  return bothOf(id, keys, platform)
}
const PLATFORMS: readonly Platform[] = ['linux', 'win', 'mac']
describe('a key is both', () => {
  test.each(PLATFORMS)('when it is Ctrl and a letter, Space or a control sign, on every system (%s)', (platform) => {
    for (const key of [
      'Ctrl-n',
      'Ctrl-t',
      'Ctrl-w',
      'Ctrl-Space',
      'Ctrl-/',
      'Ctrl-[',
      'Ctrl-]',
      'Ctrl-\\',
      'Ctrl-2',
      'Ctrl-8',
    ])
      expect(both(key, platform), key).toMatchObject({ initial: 'shell', locked: false })
    for (const key of ['Ctrl-1', 'Ctrl-9', 'Ctrl-,', 'Ctrl-=', 'Ctrl-Tab']) expect(both(key, platform), key).toBe(null)
  })
  test.each(PLATFORMS)('when it is a function key, which full-screen programs read (%s)', (platform) => {
    for (const key of ['F1', 'F6', 'Shift-F6', 'F12', 'Alt-F4'])
      expect(both(key, platform), key).toMatchObject({ initial: 'app' })
    expect(both('F13', platform)).toBe(null)
  })
  test.each(['linux', 'win'] as const)('when it is Alt and a key, the shell’s word keys (%s)', (platform) => {
    expect(both('Alt-b', platform)).toMatchObject({ initial: 'shell', says: 'back one word' })
    expect(both('Alt-.', platform)).toMatchObject({ initial: 'shell', says: 'last argument again' })
    expect(both('Alt-h', platform)).toMatchObject({ initial: 'shell' })
    expect(both('Alt-3', platform)).toMatchObject({ initial: 'app', says: 'repeat count' })
    expect(both('Alt-ArrowLeft', platform)).toMatchObject({ initial: 'shell' })
    expect(both('Ctrl-ArrowLeft', platform)).toMatchObject({ initial: 'shell' })
    expect(both('Ctrl-PageDown', platform)).toMatchObject({ initial: 'app' })
  })
  test('when it is Option and a key on a Mac, which types a character', () => {
    expect(both('Alt-l', 'mac')).toMatchObject({ initial: 'shell', says: 'types a character' })
    expect(both('Alt-3', 'mac')).toMatchObject({ initial: 'shell' })
  })
  test('and Ctrl+C is the terminal’s, always', () => {
    for (const platform of PLATFORMS) {
      const found = both('Ctrl-c', platform)
      expect(found).toMatchObject({ locked: true, initial: 'shell' })
      if (found) expect(wayOf(found, { 'app.scratchpad': 'app' })).toBe('shell')
    }
  })
  test('and the terminal’s own copy, paste and select all are both when a command is put on them', () => {
    expect(both('Ctrl-Shift-c', 'linux')).toMatchObject({ initial: 'shell', says: 'copies the selection' })
    expect(both('Ctrl-Shift-a', 'win')).toMatchObject({ initial: 'shell', says: 'selects everything' })
    expect(both('Shift-Insert', 'linux')).toMatchObject({ says: 'pastes' })
    expect(both('Ctrl-v', 'win')).toMatchObject({ says: 'pastes' })
    expect(both('Mod-k', 'mac')).toMatchObject({ says: 'clears the screen' })
  })
})
describe('a key is never both', () => {
  test('with Cmd on a Mac', () => {
    for (const key of ['Mod-w', 'Mod-t', 'Mod-n', 'Mod-Alt-n', 'Mod-Ctrl-f', 'Mod-1'])
      expect(both(key, 'mac'), key).toBe(null)
  })
  test.each(['linux', 'win'] as const)('with Ctrl and Shift or Ctrl and Alt on a letter (%s)', (platform) => {
    for (const key of [
      'Ctrl-Shift-t',
      'Ctrl-Shift-x',
      'Ctrl-Alt-n',
      'Ctrl-Alt-3',
      'Ctrl-Alt-Space',
      'Ctrl-Shift-PageUp',
    ])
      expect(both(key, platform), key).toBe(null)
  })
  test('for AltGr typing a character, or for Close window', () => {
    expect(both('Ctrl-Alt-{', 'win')).toBe(null)
    expect(both('Ctrl-Shift-w', 'linux', 'app.close-window')).toBe(null)
    expect(both('Ctrl-w', 'linux', 'app.close-window')).toBe(null)
  })
})
describe('who has the key at first', () => {
  test('is Orden for a command that works on the terminal itself', () => {
    expect(both('Ctrl-f', 'linux', 'edit.find')).toMatchObject({ initial: 'app' })
    expect(both('Ctrl-z', 'linux', 'app.zoom-in')).toMatchObject({ initial: 'app' })
  })
  test('and the answer kept, once there is one', () => {
    const found = both('Ctrl-n', 'linux')
    if (!found) throw new Error('not both')
    expect(wayOf(found, {})).toBe('shell')
    expect(wayOf(found, { 'app.scratchpad': 'app' })).toBe('app')
  })
})
