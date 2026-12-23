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
  test('and taking it away takes the key with it', () => {
    icons.set('/space/Work', 'rocket')
    icons.set('/space/Work', null)
    expect(icons.of(ROOT)).toEqual({})
  })
  test('is written where it can be read again on the next launch', () => {
    icons.set('/space/Work', 'rocket')
    expect(new FolderIcons(() => ROOT).iconOf('/space/Work')).toBe('rocket')
  })
  test('is refused for a path that is not inside the space', () => {
    icons.set('/elsewhere/Work', 'rocket')
    expect(icons.of(ROOT)).toEqual({})
  })
})
describe('a folder that moves', () => {
  test('takes its icon with it', () => {
    icons.set('/space/Work', 'rocket')
    icons.moved('/space/Work', '/space/Archive/Work')
    expect(icons.iconOf('/space/Archive/Work')).toBe('rocket')
    expect(icons.iconOf('/space/Work')).toBeNull()
  })
  test('and the icons of everything under it', () => {
    icons.set('/space/Work', 'rocket')
    icons.set('/space/Work/Deep', 'anchor')
    icons.set('/space/Working', 'compass')
    icons.moved('/space/Work', '/space/Archive/Work')
    expect(icons.of(ROOT)).toEqual({
      'Archive/Work': 'rocket',
      'Archive/Work/Deep': 'anchor',
      Working: 'compass',
    })
  })
  test('a folder that goes takes its icons with it', () => {
    icons.set('/space/Work', 'rocket')
    icons.set('/space/Work/Deep', 'anchor')
    icons.set('/space/Notes', 'compass')
    icons.gone('/space/Work')
    expect(icons.of(ROOT)).toEqual({ Notes: 'compass' })
  })
})
describe('what the account says the folders wear', () => {
  test('is taken on, with what this machine had folded in the first time', () => {
    icons.set('/space/Work', 'rocket')
    icons.adopt(ROOT, { Notes: 'anchor' }, {}, 'someone')
    expect(icons.of(ROOT)).toEqual({ Work: 'rocket', Notes: 'anchor' })
  })
  test('and after that it is the one copy, so a removal elsewhere lands here', () => {
    icons.set('/space/Work', 'rocket')
    icons.adopt(ROOT, { Work: 'rocket' }, {}, 'someone')
    icons.adopt(ROOT, {}, {}, 'someone')
    expect(icons.of(ROOT)).toEqual({})
  })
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
  test('is taken on, with what this machine had folded in the first time', () => {
    icons.set('/space/Work', 'rocket', 'violet')
    icons.adopt(ROOT, { Notes: 'anchor' }, { Notes: 'teal' }, 'someone')
    expect(icons.tintOf('/space/Work')).toBe('violet')
    expect(icons.tintOf('/space/Notes')).toBe('teal')
  })
  test('and after that it is the one copy, so a colour taken away elsewhere lands', () => {
    icons.set('/space/Work', 'rocket', 'violet')
    icons.adopt(ROOT, { Work: 'rocket' }, { Work: 'violet' }, 'someone')
    icons.adopt(ROOT, { Work: 'rocket' }, {}, 'someone')
    expect(icons.iconOf('/space/Work')).toBe('rocket')
    expect(icons.tintOf('/space/Work')).toBeNull()
  })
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
  test('and once the account has heard it, the account is the one copy again', () => {
    icons.set('/space/Work', 'rocket', 'teal')
    icons.adopt(ROOT, { Work: 'rocket' }, { Work: 'teal' }, 'someone')
    icons.adopt(ROOT, {}, {}, 'someone')
    expect(icons.of(ROOT)).toEqual({})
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
  test('and nothing at all from something that is not a map', () => {
    expect(folderIconMap(null)).toEqual({})
    expect(folderIconMap('rocket')).toEqual({})
    expect(folderIconMap([['Work', 'rocket']])).toEqual({})
  })
  test('stops at the number a space may keep', () => {
    const many = Object.fromEntries(
      Array.from({ length: MOST_FOLDER_ICONS + 10 }, (_, at) => [`Folder ${at}`, 'rocket']),
    )
    expect(Object.keys(folderIconMap(many))).toHaveLength(MOST_FOLDER_ICONS)
  })
  test('which is also where choosing another one stops', () => {
    for (let at = 0; at < MOST_FOLDER_ICONS; at++) icons.set(`/space/Folder ${at}`, 'rocket')
    icons.set('/space/One too many', 'anchor')
    expect(icons.iconOf('/space/One too many')).toBeNull()
    icons.set('/space/Folder 0', 'anchor')
    expect(icons.iconOf('/space/Folder 0')).toBe('anchor')
  })
})
