import { afterEach, describe, expect, test, vi } from 'vitest'

const on = { platform: 'linux' }
vi.stubGlobal('window', { __TAURI_INTERNALS__: {}, __TAURI_OS_PLUGIN_INTERNALS__: on })
const { insideOnly, nameOnDisk, namesByShortName, shortNamedIn } = await import('./inside')
afterEach(() => {
  on.platform = 'linux'
})
const FOLDER = '/spaces/Work'
const KEPT = '/spaces/.orden/Work/Work'
describe('a path a link may be joined to a space by', () => {
  test('is the path itself, tidied', () => {
    expect(insideOnly('notes/Plan.md', FOLDER)).toBe('notes/Plan.md')
    expect(insideOnly('notes\\Plan.md', FOLDER)).toBe('notes/Plan.md')
    expect(insideOnly('  notes//./Plan.md  ', FOLDER)).toBe('notes/Plan.md')
    expect(insideOnly('/notes/Plan.md', FOLDER)).toBeNull()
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
      expect([insideOnly(said, FOLDER), insideOnly(said, KEPT)], said).toEqual([null, null])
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
      expect([insideOnly(said, FOLDER), insideOnly(said, KEPT)], said).toEqual([null, null])
    }
  })
  test.each(['Diary./secret.md', 'Plans.md.', 'Diary /secret.md', 'Plans.md ..'])(
    'on Windows, in a folder, is never %j, which Windows opens as another; a space Orden keeps, or another system, holds it',
    (said) => {
      expect(insideOnly(said, FOLDER)).toBe(said)
      on.platform = 'windows'
      expect(insideOnly(said, FOLDER)).toBeNull()
      expect(insideOnly(said, KEPT)).toBe(said)
      expect(insideOnly('Mr. Smith/Plan.md', FOLDER)).toBe('Mr. Smith/Plan.md')
    },
  )
  test.each(['notes/\0.md', 'notes/two\nlines.md', 'notes/\x7f.md', '   ', './'])(
    'is never what no file can be named, nor nothing: %j',
    (said) => {
      expect(insideOnly(said, KEPT)).toBeNull()
    },
  )
  test('but may be a name Windows keeps for a device, since a space holds one', () => {
    for (const said of ['NUL', 'nul.md', 'notes/COM¹.md', 'CONOUT$.md']) expect(insideOnly(said, FOLDER)).toBe(said)
  })
})
test('a name written to a Windows disk is one insideOnly lets by there', () => {
  on.platform = 'windows'
  for (const said of ['Diary.', 'Plan ', '. .', 'aux', 'aux.', 'Plan.md']) {
    const name = nameOnDisk(said)
    expect(insideOnly(name, FOLDER), said).toBe(name)
  }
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
test('a short name is another name only in a folder: a space Orden keeps holds it as its own', () => {
  expect([FOLDER, KEPT].map((root) => shortNamedIn(root, 'PRIVAT~1/Diary.md'))).toEqual([true, false])
})
