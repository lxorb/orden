import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { FolderIcons, folderIconMap, MOST_FOLDER_ICONS } from './folder-icons.svelte'

vi.stubGlobal('localStorage', memoryStorage())
const ROOT = '/space'
let icons: FolderIcons
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  icons = new FolderIcons(() => ROOT)
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})
describe('the icon a folder wears', () => {
  test('is kept under the folder s path as the space speaks it', () => {
    icons.set('/space/Work', 'rocket')
    expect(icons.of(ROOT)).toEqual({ Work: 'rocket' })
    expect(icons.iconOf('/space/Work')).toBe('rocket')
  })
  test('is found by a path on this disk or by the space s own', () => {
    icons.set('/space/Work/Deep', 'anchor')
    expect(icons.iconOf('/space/Work/Deep')).toBe('anchor')
    expect(icons.iconOf('Work/Deep')).toBe('anchor')
  })
  test('is refused for a path that is not inside the space', () => {
    icons.set('/elsewhere/Work', 'rocket')
    expect(icons.of(ROOT)).toEqual({})
  })
})
test('a folder deleted or moved keeps its colour, and what it wears since is not put over', () => {
  icons.set('/space/Work', 'rocket', 'red')
  icons.gone('/space/Work', ROOT, 'back')
  icons.cameBack('/space/Job', ROOT, 'back')
  icons.moved('/space/Job', '/space/Old/Job', ROOT)
  expect([icons.iconOf('/space/Old/Job'), icons.tintOf('/space/Old/Job')]).toEqual(['rocket', 'red'])
  icons.gone('/space/Old', ROOT, 'again')
  icons.set('/space/Old/Job', 'anchor')
  icons.cameBack('/space/Old', ROOT, 'again')
  expect([icons.iconOf('/space/Old/Job'), icons.tintOf('/space/Old/Job')]).toEqual(['anchor', null])
})
describe('what the account says the folders wear', () => {
  test('a different account signing in folds again, since its copy is another one', () => {
    icons.set('/space/Work', 'rocket')
    icons.adopt(ROOT, {}, {}, 'someone')
    icons.adopt(ROOT, { Notes: 'anchor' }, {}, 'somebody else')
    expect(icons.of(ROOT)).toEqual({ Work: 'rocket', Notes: 'anchor' })
  })
  test('is read rather than trusted', () => {
    icons.set('/space/Work', 'rocket')
    icons.adopt(ROOT, undefined, undefined, 'someone')
    expect(icons.of(ROOT)).toEqual({ Work: 'rocket' })
  })
})
describe('what the account says those icons are drawn in', () => {
  test('and a colour changed elsewhere lands on the icon that was already here', () => {
    icons.set('/space/Work', 'rocket', 'violet')
    icons.adopt(ROOT, { Work: 'rocket' }, { Work: 'violet' }, 'someone')
    icons.adopt(ROOT, { Work: 'rocket' }, { Work: 'red' }, 'someone')
    expect(icons.tintOf('/space/Work')).toBe('red')
  })
  test('is read rather than trusted, so an older service takes nothing away', () => {
    icons.set('/space/Work', 'rocket', 'violet')
    icons.adopt(ROOT, { Work: 'rocket' }, undefined, 'someone')
    expect(icons.tintOf('/space/Work')).toBe('violet')
  })
})
describe('a choice the account has not heard', () => {
  test('is kept and folded in rather than replaced by the account s copy', () => {
    icons.adopt(ROOT, { Work: 'rocket' }, { Work: 'violet' }, 'someone')
    icons.set('/space/Work', 'rocket', 'teal')
    icons.set('/space/Notes', 'anchor', 'red')
    icons.adopt(ROOT, { Work: 'rocket' }, { Work: 'violet' }, 'someone')
    expect(icons.tintOf('/space/Work')).toBe('teal')
    expect(icons.tintOf('/space/Notes')).toBe('red')
    expect(icons.iconOf('/space/Notes')).toBe('anchor')
  })
})
describe('reading a map somebody else wrote', () => {
  test('keeps the pairs and drops everything that is not one', () => {
    expect(
      folderIconMap({
        Work: 'rocket',
        Notes: 7,
        Blank: '   ',
        '/absolute': 'anchor',
        'out/../side': 'anchor',
        'back\\slash': 'anchor',
      }),
    ).toEqual({ Work: 'rocket' })
  })
  test('keeps a picture up to its longest, and a tint only as long as a name', () => {
    const picture = (length: number) => `data:image/png;base64,${'A'.repeat(length - 22)}`
    expect(folderIconMap({ Work: picture(2048), Notes: picture(2049) })).toEqual({ Work: picture(2048) })
    expect(folderIconMap({ Work: 'a'.repeat(64), Notes: 'a'.repeat(65) }, 64)).toEqual({ Work: 'a'.repeat(64) })
  })
  test('stops at the number a space may keep, and so does choosing another one', () => {
    const many = Array.from({ length: MOST_FOLDER_ICONS + 10 }, (_, at) => [`Folder ${at}`, 'rocket'])
    expect(Object.keys(folderIconMap(Object.fromEntries(many)))).toHaveLength(MOST_FOLDER_ICONS)
    for (let at = 0; at < MOST_FOLDER_ICONS; at++) icons.set(`/space/Folder ${at}`, 'rocket')
    icons.set('/space/One too many', 'anchor')
    expect(icons.iconOf('/space/One too many')).toBeNull()
    icons.set('/space/Folder 0', 'anchor')
    expect(icons.iconOf('/space/Folder 0')).toBe('anchor')
  })
})
