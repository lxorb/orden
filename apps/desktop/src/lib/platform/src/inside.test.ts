import { describe, expect, test, vi } from 'vitest'
import { insideOnly, namesByShortName } from './inside'

describe('a path a link may be joined to a space by', () => {
  test('is the path itself, tidied', () => {
    expect(insideOnly('notes/Plan.md')).toBe('notes/Plan.md')
    expect(insideOnly('notes\\Plan.md')).toBe('notes/Plan.md')
    expect(insideOnly('  notes//./Plan.md  ')).toBe('notes/Plan.md')
    expect(insideOnly('/notes/Plan.md')).toBeNull()
  })
  test('never leaves the space', () => {
    for (const said of [
      '../outside.md',
      'notes/../../outside.md',
      'notes/..',
      '..',
      '../',
      'notes\\..\\..\\outside.md',
    ]) {
      expect(insideOnly(said), said).toBeNull()
    }
  })
  test('is never a path of its own', () => {
    for (const said of [
      '/etc/passwd',
      'C:/Windows/System32/drivers/etc/hosts',
      'c:notes.md',
      '//server/share/note.md',
      '\\\\server\\share\\note.md',
    ]) {
      expect(insideOnly(said), said).toBeNull()
    }
  })
  test('on Windows, holds no name Windows would open as another, without its last dots or spaces', () => {
    vi.stubGlobal('window', { __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'windows' } })
    try {
      for (const said of ['Diary./secret.md', 'Plans.md.', 'Diary /secret.md', 'Plans.md ..']) {
        expect(insideOnly(said), said).toBeNull()
      }
      expect(insideOnly('Mr. Smith/Plan.md')).toBe('Mr. Smith/Plan.md')
    } finally {
      vi.unstubAllGlobals()
    }
    expect(insideOnly('Diary./secret.md')).toBe('Diary./secret.md')
  })
  test.each([
    'notes/\0.md',
    'notes/two\nlines.md',
    'notes/\x7f.md',
    'nul.md',
    'notes/COM¹.md',
    'CONOUT$.md',
    '   ',
    './',
  ])('is never what no file can be named, nor what Windows keeps for a device, nor nothing: %j', (said) => {
    expect(insideOnly(said)).toBeNull()
  })
  test('but may begin like a device', () => {
    expect([insideOnly('console.md'), insideOnly('notes/COM10.md')]).toEqual(['console.md', 'notes/COM10.md'])
  })
})
test.each<[unknown, ...Parameters<typeof namesByShortName>]>([
  [true, 'PRIVAT~1/Diary.md'],
  [true, 'THERAP~1.MD'],
  [true, 'Work/priva~12/Diary.md'],
  [false, 'Private Journal/Diary.md'],
  [false, 'Plan ~2.md'],
  [false, 'Notes~ideas.md'],
  [true, 'PRIVAT~1./Diary.md'],
  [true, 'Notes/DIARY~1.MD. .'],
  [true, 'C:\\Users\\me\\Orden\\Work\\PRIVAT~1'],
  [false, 'C:\\Users\\me\\Orden\\Work\\Private'],
])('%j from %j', (expected, ...args) => {
  expect(namesByShortName(...args)).toBe(expected)
})
