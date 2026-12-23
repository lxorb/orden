import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { Excluded, excludedPaths, MOST_EXCLUDED } from './excluded.svelte'

vi.stubGlobal('localStorage', memoryStorage())
const ROOT = '/space'
const at = (relative: string) => `${ROOT}/${relative}`
let excluded: Excluded
beforeEach(() => {
  localStorage.clear()
  excluded = new Excluded(() => ROOT)
})
describe('leaving a path out', () => {
  test('is kept as the space speaks of it, not as this disk does', () => {
    excluded.toggle(at('Archive'))
    expect(excluded.of(ROOT)).toEqual(['Archive'])
  })
  test('and is asked by either path', () => {
    excluded.toggle(at('Archive'))
    expect(excluded.has(at('Archive'))).toBe(true)
    expect(excluded.has('Archive')).toBe(true)
  })
  test('and a folder stands for everything under it', () => {
    excluded.toggle(at('Archive'))
    expect(excluded.has(at('Archive/Old plan.md'))).toBe(true)
    expect(excluded.has(at('Archive/2025/Older.md'))).toBe(true)
    expect(excluded.has(at('Archived.md'))).toBe(false)
  })
  test('and the same path again takes it back', () => {
    excluded.toggle(at('Archive'))
    excluded.toggle(at('Archive'))
    expect(excluded.of(ROOT)).toEqual([])
  })
  test('and a note inside a folder already left out says nothing more', () => {
    excluded.toggle(at('Archive'))
    excluded.toggle(at('Archive/Old plan.md'))
    expect(excluded.of(ROOT)).toEqual(['Archive'])
  })
  test('and only the path itself is the one that can be taken back', () => {
    excluded.toggle(at('Archive'))
    expect(excluded.names(at('Archive'))).toBe(true)
    expect(excluded.names(at('Archive/Old plan.md'))).toBe(false)
  })
  test('and a folder left out takes over from the notes inside it', () => {
    excluded.toggle(at('Archive/Old plan.md'))
    excluded.toggle(at('Archive/2025/Older.md'))
    excluded.toggle(at('Archive'))
    expect(excluded.of(ROOT)).toEqual(['Archive'])
  })
  test('and a path that climbs out of the space is not one to leave out', () => {
    excluded.toggle('/elsewhere/Note.md')
    expect(excluded.of(ROOT)).toEqual([])
  })
  test('and there is a ceiling, which is the service s ceiling', () => {
    for (let one = 0; one <= MOST_EXCLUDED + 5; one++) excluded.toggle(at(`note-${one}.md`))
    expect(excluded.of(ROOT)).toHaveLength(MOST_EXCLUDED)
  })
})
describe('a path that moves or goes', () => {
  test('takes its exclusion with it, and everything under it', () => {
    excluded.toggle(at('Archive'))
    excluded.moved(at('Archive'), at('Old/Archive'))
    expect(excluded.of(ROOT)).toEqual(['Old/Archive'])
    expect(excluded.has(at('Old/Archive/Note.md'))).toBe(true)
  })
  test('and a note moved inside a folder that moved is re-keyed once', () => {
    excluded.toggle(at('Work/Old plan.md'))
    excluded.moved(at('Work'), at('Archive'))
    expect(excluded.of(ROOT)).toEqual(['Archive/Old plan.md'])
  })
  test('and a path that has gone is forgotten', () => {
    excluded.toggle(at('Archive/Old.md'))
    excluded.gone(at('Archive'))
    expect(excluded.of(ROOT)).toEqual([])
  })
})
describe('reading what storage answers with', () => {
  test('keeps the paths and leaves the rest', () => {
    expect(excludedPaths(['Archive', { glob: '*.tmp' }, 7, '', 'Work'])).toEqual(['Archive', 'Work'])
  })
  test('and each path once', () => {
    expect(excludedPaths(['a', 'b', 'a'])).toEqual(['a', 'b'])
  })
  test('and answers with nothing at all for what is not a list', () => {
    expect(excludedPaths(null)).toEqual([])
    expect(excludedPaths('Archive')).toEqual([])
    expect(excludedPaths({ 0: 'Archive' })).toEqual([])
  })
})
describe('what the account holds', () => {
  test('and this machine s own are folded in the first time', () => {
    excluded.toggle(at('Mine'))
    excluded.adopt(ROOT, ['Theirs'], 'u1')
    expect(excluded.of(ROOT)).toEqual(['Theirs', 'Mine'])
  })
  test('and a service too old to know about the list takes nothing away', () => {
    excluded.toggle(at('Mine'))
    excluded.adopt(ROOT, undefined, 'u1')
    expect(excluded.of(ROOT)).toEqual(['Mine'])
  })
  test('and a path left out while the account could not hear it is still left out after', async () => {
    excluded.adopt(ROOT, ['Theirs'], 'u1')
    excluded.toggle(at('Mine'))
    await vi.dynamicImportSettled()
    excluded.adopt(ROOT, ['Theirs'], 'u1')
    expect(excluded.of(ROOT)).toEqual(['Theirs', 'Mine'])
    expect(new Excluded(() => ROOT).of(ROOT)).toEqual(['Theirs', 'Mine'])
  })
})
