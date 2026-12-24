import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  folderOf,
  insideItsSpace,
  keptShaped,
  movedTo,
  nameOf,
  noteName,
  notePath,
  pathKey,
  placesOf,
  relativePath,
  relativeTo,
  rootedAt,
  samePath,
  spaceNamed,
  within,
} from './space-paths'

const os = vi.hoisted(() => ({ name: '' }))
vi.mock('./tauri', () => ({
  platform: () => os.name,
}))
test('a space named is that one or none: by its id, as written, or whatever the capitals where only one fits', () => {
  const [big, small, home] = ['Work', 'work', 'Home'].map((name, at) => ({ id: String(at), name }))
  const spaces = [big!, small!, home!]
  expect(['1', 'Work', 'work', ' home '].map((named) => spaceNamed(spaces, named))).toEqual([small, big, small, home])
  expect(['WORK', 'Garden'].map((named) => spaceNamed(spaces, named))).toEqual([undefined, undefined])
})
test('a path is told from its root whatever its separators, and one from elsewhere stays whole', () => {
  expect(relativeTo('C:\\Notes\\Work', 'C:\\Notes\\Work\\ideas\\Plan.md')).toBe('ideas/Plan.md')
  expect(relativeTo('/notes', '/elsewhere/Plan.md')).toBe('/elsewhere/Plan.md')
})
test.each([
  ['ideas/deep/Plan.md', 'ideas/deep', 'Plan.md', 'Plan'],
  ['C:\\Notes\\Plan.markdown', 'C:\\Notes', 'Plan.markdown', 'Plan'],
  ['/notes.txt', '', 'notes.txt', 'notes.txt'],
  ['Plan.md', '', 'Plan.md', 'Plan'],
  ['ideas/deep/', 'ideas/deep', '', ''],
])('%j is in the folder %j under the name %j, as the note %j', (path, folder, name, note) => {
  expect([folderOf(path), nameOf(path), noteName(path)]).toEqual([folder, name, note])
})
test.each([
  ['', 'ideas/Plan.md', 'ideas/Plan.md'],
  ['ideas', 'ideas/deep/Plan.md', 'deep/Plan.md'],
  ['ideas/deep', 'Plan.md', '../../Plan.md'],
  ['ideas', 'later/Plan.md', '../later/Plan.md'],
])('a link from %j to %j is written %j', (from, to, written) => {
  expect(relativePath(from, to)).toBe(written)
})
test('a path a store may keep is one inside its space', () => {
  expect(insideItsSpace('a/b/Read me.md')).toBe(true)
  for (const path of ['/etc/passwd', 'c:/x.pdf', 'C:\\Windows\\x.pdf', '../out.md', 'a/../../out.md', '', 'a\nb.md']) {
    expect(insideItsSpace(path), path).toBe(false)
  }
})
test.each<[string, string | null, string | null, string[]]>([
  [
    'papers/Paper.pdf',
    'C:\\Work\\Lectures\\Paper.pages',
    'C:\\Work',
    ['C:\\Work\\Lectures\\papers\\Paper.pdf', 'C:\\Work\\papers\\Paper.pdf'],
  ],
  ['../Paper.pdf', '/Work/Lectures/Paper.pages', '/Work', ['/Work/Lectures/../Paper.pdf', '/Work/../Paper.pdf']],
  ['Paper.pdf', '/Work/Paper.pages', '/Work', ['/Work/Paper.pdf']],
  ['C:/Elsewhere/Paper.pdf', '/Work/Paper.pages', '/Work', ['C:/Elsewhere/Paper.pdf']],
  ['/elsewhere/Paper.pdf', '/Work/Paper.pages', '/Work', ['/elsewhere/Paper.pdf']],
  ['Paper.pdf', null, null, ['Paper.pdf']],
  ['', '/Work/Paper.pages', '/Work', []],
])('%j named in %j is looked for beside it, then under its space', (file, note, root, places) => {
  expect(placesOf(file, note, root)).toEqual(places)
})
test.each([
  ['Notes/Plan.markdown', 'Notes/Plan.markdown'],
  ['folder.d/Plan', 'folder.d/Plan.md'],
  ['v1.2 plan', 'v1.2 plan.md'],
  ['Meeting 10.27', 'Meeting 10.27.md'],
  ['Board.canvas', null],
  ['files/report.pdf', null],
])('%j names the note %j', (named, path) => {
  expect(notePath(named)).toBe(path)
})
describe('the space a folder names', () => {
  const spaces = [
    { id: 'a', root: '/Caf\u00e9' },
    { id: 'b', root: '/Notes' },
  ]
  test('is found however the folder is spelled', () => {
    expect(rootedAt(spaces, '/Cafe\u0301')?.id).toBe('a')
    expect(rootedAt(spaces, '/Notes/')?.id).toBe('b')
    expect(rootedAt(spaces, '\\Notes')?.id).toBe('b')
  })
  test('is no space for a folder none holds, nor for none at all', () => {
    expect(rootedAt(spaces, '/Notes/inside')).toBeUndefined()
    expect(rootedAt(spaces, null)).toBeUndefined()
    expect(rootedAt(spaces, undefined)).toBeUndefined()
  })
})
describe('a space kept here', () => {
  test('is the file named as its folder, one under the home folder', () => {
    expect(keptShaped('/spaces/.orden/Plans/Plans')).toBe(true)
    expect(keptShaped('C:\\spaces\\.orden\\Plans\\Plans\\')).toBe(true)
    expect(keptShaped('/spaces/Plans')).toBe(false)
    expect(keptShaped('/spaces/.orden/Plans/Other')).toBe(false)
  })
})
describe('a name Windows ends with a dot or a space', () => {
  afterEach(() => {
    os.name = ''
  })
  test('is the name without them, as Windows opens it', () => {
    os.name = 'windows'
    expect(within('C:\\Notes\\Private', 'C:\\Notes\\Private.\\Diary.md')).toBe('Diary.md')
    expect(samePath('C:\\Notes\\Diary.md', 'C:\\Notes\\Diary.md. .')).toBe(true)
    expect(pathKey('C:\\Notes\\Private.\\Diary.md ')).toBe(pathKey('C:\\Notes\\Private\\Diary.md'))
    expect(within('C:\\Notes\\Private', 'C:\\Notes\\Private..\\Diary.md')).toBeNull()
    expect(samePath('C:\\Notes\\...', 'C:\\Notes')).toBe(false)
  })
  test('is a name of its own elsewhere', () => {
    os.name = 'linux'
    expect(within('/notes/Private', '/notes/Private./Diary.md')).toBeNull()
    expect(samePath('/notes/Diary.md', '/notes/Diary.md.')).toBe(false)
  })
})
describe('a path that steps back out of a folder', () => {
  test.each([
    ['/s/Work', '/s/Work/../Secret/x.md'],
    ['/s/Work', '/s/Work/a/../../Secret/x.md'],
    ['C:\\s\\Work', 'C:\\s\\Work\\..\\Secret\\x.md'],
    ['/s/Work', '/s/work/../Secret/x.md'],
  ])('is not inside %s: %s', (folder, path) => {
    expect(within(folder, path)).toBeNull()
    expect(movedTo(path, folder, '/s/Elsewhere')).toBeNull()
  })
  test('and a path that only names a dotted file is still inside', () => {
    expect(within('/s/Work', '/s/Work/..notes/x.md')).toBe('..notes/x.md')
    expect(within('/s/Work', '/s/Work/a/b.md')).toBe('a/b.md')
    expect(within('/s/Work', '/s/Work')).toBe('')
  })
})
