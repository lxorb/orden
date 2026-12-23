import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { Archive, archiveMap, merged, MOST_ARCHIVED, REMEMBERED, trimmed } from './archive.svelte'

vi.stubGlobal('localStorage', memoryStorage())
const ROOT = '/space'
const at = (relative: string) => `${ROOT}/${relative}`
let archive: Archive
function changeAt(put: string[], back: string[], now: number) {
  vi.setSystemTime(now)
  archive.change(ROOT, put, back)
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(10_000)
  localStorage.clear()
  archive = new Archive(() => ROOT)
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})
describe('putting a row away', () => {
  test('keeps it as the space speaks of it, with the moment it went', async () => {
    changeAt(['Plan.md'], [], 1000)
    expect(archive.of(ROOT)).toEqual({ 'Plan.md': 1000 })
    expect([...archive.keysOf(ROOT)]).toEqual(['Plan.md'])
  })
  test('is asked by either spelling of the path', async () => {
    changeAt(['Plan.md'], [], 1000)
    expect(archive.has(at('Plan.md'))).toBe(true)
    expect(archive.has('Plan.md')).toBe(true)
    expect(archive.has(at('Other.md'))).toBe(false)
  })
  test('and a folder hides everything under it, but not a neighbour sharing its name', async () => {
    changeAt(['Old'], [], 1000)
    expect(archive.has(at('Old/2019/Taxes.md'))).toBe(true)
    expect(archive.coverIn(ROOT, at('Old/2019/Taxes.md'))).toBe('Old')
    expect(archive.has(at('Older.md'))).toBe(false)
  })
  test('is written down, and read back by a store made later', async () => {
    changeAt(['Plan.md'], [], 1000)
    expect(localStorage.getItem('orden:archived')).toContain('Plan.md')
    expect(new Archive(() => ROOT).has(at('Plan.md'))).toBe(true)
  })
  test('knows whether a folder holds something archived, which is what deleting asks', async () => {
    changeAt(['Work/Old/Plan.md'], [], 1000)
    expect(archive.holdsIn(ROOT, at('Work'))).toBe(true)
    expect(archive.holdsIn(ROOT, at('Work/Old/Plan.md'))).toBe(true)
    expect(archive.holdsIn(ROOT, at('Work/New'))).toBe(false)
  })
})
describe('taking it back', () => {
  test('keeps the restore, later than the archive, so another machine hears it', async () => {
    changeAt(['Plan.md'], [], 1000)
    changeAt([], ['Plan.md'], 2000)
    expect(archive.has(at('Plan.md'))).toBe(false)
    expect(archive.of(ROOT)).toEqual({ 'Plan.md': -2000 })
    expect(archive.any).toBe(false)
  })
  test('always lands later than what it changes, whatever this clock says', async () => {
    changeAt(['Plan.md'], [], 5000)
    changeAt([], ['Plan.md'], 1000)
    expect(archive.of(ROOT)['Plan.md']).toBe(-5001)
  })
  test('of something that was never archived changes nothing', async () => {
    changeAt([], ['Plan.md'], 1000)
    expect(archive.of(ROOT)).toEqual({})
  })
})
describe('a row that moves', () => {
  test('carries the archive to its new path, and takes it back at the old one', async () => {
    changeAt(['Old'], [], 1000)
    vi.setSystemTime(3000)
    archive.moved(at('Old'), at('Older'))
    expect(archive.has(at('Older/Plan.md'))).toBe(true)
    expect(archive.has(at('Old/Plan.md'))).toBe(false)
    expect(archive.of(ROOT)).toEqual({ Older: 3000, Old: -3000 })
  })
  test('and everything archived inside a folder that moves goes with it', async () => {
    changeAt(['Work/Old/Plan.md'], [], 1000)
    archive.moved(at('Work'), at('Jobs'))
    expect(archive.has(at('Jobs/Old/Plan.md'))).toBe(true)
  })
  test('goes with a deleted note, so a new one of its name is not away, and comes back with it', async () => {
    changeAt(['Work', 'Work/Old.md', 'Plan.md'], [], 1000)
    archive.gone(at('Work'), ROOT, 't1')
    expect([...archive.keysOf(ROOT)]).toEqual(['Plan.md'])
    archive.cameBack(at('Work 2'), ROOT, 't1')
    expect([...archive.keysOf(ROOT)].sort()).toEqual(['Plan.md', 'Work 2', 'Work 2/Old.md'])
  })
  test("into another space, the archive goes into that space's map", async () => {
    const HOME = '/home'
    changeAt(['Projects/Old.md', 'Plan.md'], [], 1000)
    vi.setSystemTime(3000)
    archive.moved(at('Projects'), `${HOME}/Projects`, ROOT, HOME)
    archive.moved(at('Plan.md'), `${HOME}/Ideas/Plan.md`, ROOT, HOME)
    expect(archive.holdsIn(ROOT, at('Projects/Old.md'))).toBe(false)
    expect(archive.holdsIn(ROOT, at('Plan.md'))).toBe(false)
    expect(archive.of(HOME)).toEqual({ 'Projects/Old.md': 3000, 'Ideas/Plan.md': 3000 })
    expect(archive.of(ROOT)).toEqual({ 'Projects/Old.md': -3000, 'Plan.md': -3000 })
  })
  test('a space renamed takes its archive along', async () => {
    changeAt(['Plan.md'], [], 1000)
    archive.spaceMoved(ROOT, '/renamed')
    expect(archive.of('/renamed')).toEqual({ 'Plan.md': 1000 })
    expect(archive.of(ROOT)).toEqual({})
  })
  test('and a space that has gone is forgotten', async () => {
    changeAt(['Plan.md'], [], 1000)
    archive.forget(ROOT)
    expect(archive.of(ROOT)).toEqual({})
  })
})
describe('the account', () => {
  test('meets this machine entry by entry, so both sides keep what they did', async () => {
    changeAt(['Mine.md'], [], 1000)
    await archive.adopt(ROOT, { 'Theirs.md': 2000 }, 'account')
    expect(archive.of(ROOT)).toEqual({ 'Mine.md': 1000, 'Theirs.md': 2000 })
  })
  test('and a restore made later on another machine wins over this archive', async () => {
    changeAt(['Plan.md'], [], 1000)
    await archive.adopt(ROOT, { 'Plan.md': -2000 }, 'account')
    expect(archive.has(at('Plan.md'))).toBe(false)
  })
  test('but not one made earlier', async () => {
    changeAt(['Plan.md'], [], 3000)
    await archive.adopt(ROOT, { 'Plan.md': -2000 }, 'account')
    expect(archive.has(at('Plan.md'))).toBe(true)
  })
})
describe('the map', () => {
  test('keeps paths inside the space with whole moments, and nothing else', () => {
    expect(
      archiveMap({
        'Plan.md': 5,
        '/etc': 5,
        'C:/x': 5,
        '../x': 5,
        'Half.md': 1.5,
        'Zero.md': 0,
        'Word.md': 'soon',
      }),
    ).toEqual({ 'Plan.md': 5 })
    expect(archiveMap(null)).toEqual({})
    expect(archiveMap(['Plan.md'])).toEqual({})
  })
  test('meets another the same way round from either side', () => {
    const one = { a: 5, b: -7, c: 3 }
    const other = { a: -6, b: 6, d: 1 }
    expect(merged(one, other, 10)).toEqual(merged(other, one, 10))
    expect(merged(one, other, 10)).toEqual({ a: -6, b: -7, c: 3, d: 1 })
  })
  test('keeps a row archived on an exact tie', () => {
    expect(merged({ a: -5 }, { a: 5 }, 10)).toEqual({ a: 5 })
    expect(merged({ a: 5 }, { a: -5 }, 10)).toEqual({ a: 5 })
  })
  test('forgets a restore once every machine has had a month to hear it', () => {
    const now = 10 * REMEMBERED
    expect(trimmed({ old: -(now - REMEMBERED - 1), fresh: -(now - 5), kept: 1 }, now)).toEqual({
      fresh: -(now - 5),
      kept: 1,
    })
  })
  test('and past its ceiling drops the oldest restores before anything archived', () => {
    const map: Record<string, number> = { restored: -(REMEMBERED + 1) }
    for (let one = 0; one < MOST_ARCHIVED; one++) map[`n${one}`] = one + 1
    const cut = trimmed(map, REMEMBERED + 2)
    expect(Object.keys(cut)).toHaveLength(MOST_ARCHIVED)
    expect(cut.restored).toBeUndefined()
  })
})
