import { describe, expect, test } from 'vitest'
import { longAgo } from '../../platform/src/api'
import { FROZEN_AFTER, isSaver, overCap, rest, type Resting, SAVING } from './resting'

const MINUTES = 60_000
const HOURS = 60 * MINUTES
function page(
  id: string,
  minutes: number,
  { busy = false, ...more }: Partial<Resting['page'] & Resting> = {},
): Resting {
  const quiet = {
    live: true,
    onScreen: false,
    frozen: false,
    loading: false,
    playing: false,
    heard: longAgo,
    inPrivate: false,
  }
  return { id, busy, page: { ...quiet, looked: () => minutes * MINUTES, edited: false, ...more } }
}
describe('with Memory saver off, which is where it starts', () => {
  test('a page out of sight is frozen at five minutes and asked about again then', () => {
    expect(rest(page('a', 0), 'off')).toEqual({ act: null, again: FROZEN_AFTER })
    expect(rest(page('a', 4), 'off')).toEqual({ act: null, again: MINUTES })
    expect(rest(page('a', 5), 'off')).toEqual({ act: 'freeze', again: null })
  })
  test('is never taken down, however long it is out of sight', () => {
    expect(rest(page('a', 10 * 60), 'off').act).toBe('freeze')
    expect(rest(page('a', 10 * 60, { frozen: true }), 'off')).toEqual({
      act: null,
      again: null,
    })
  })
  test('nor for how many are running', () => {
    const many = Array.from({ length: 40 }, (_, at) => page(`p${String(at)}`, at))
    expect(overCap(many, 'off')).toEqual([])
  })
})
describe('what is never frozen', () => {
  test('the page on screen, nor one under a menu', () => {
    expect(rest(page('a', 60, { onScreen: true }), 'off').act).toBeNull()
  })
  test.each([
    ['playing', { playing: true }],
    ['heard two minutes ago', { heard: () => 2 * MINUTES }],
    ['loading', { loading: true }],
    ['acted in by an agent, in a call or waiting to notify', { busy: true }],
  ])('a page %s, asked about again a freeze later', (_, more) => {
    expect(rest(page('a', 60, more), 'off')).toEqual({ act: null, again: FROZEN_AFTER })
  })
  test('a page heard more than five minutes ago is quiet', () => {
    expect(rest(page('a', 60, { heard: () => 6 * MINUTES }), 'off').act).toBe('freeze')
  })
})
describe('with Memory saver on', () => {
  test('a page out of sight is parked after its strength’s time, frozen before', () => {
    const { after } = SAVING.maximum
    expect(rest(page('a', 29), 'maximum')).toEqual({ act: 'freeze', again: MINUTES })
    expect(rest(page('a', 29, { frozen: true }), 'maximum').act).toBeNull()
    expect(rest(page('a', after / MINUTES, { frozen: true }), 'maximum')).toEqual({
      act: 'park',
      again: FROZEN_AFTER,
    })
  })
  test('each strength waits as long as it says', () => {
    expect(rest(page('a', 5 * 60), 'moderate').act).toBe('freeze')
    expect(rest(page('a', 6 * 60), 'moderate').act).toBe('park')
    expect(rest(page('a', 3 * 60), 'balanced').act).toBe('freeze')
    expect(rest(page('a', 4 * 60), 'balanced').act).toBe('park')
    expect(SAVING.moderate.after).toBe(6 * HOURS)
  })
  test('beyond its count, the pages looked at longest ago go first', () => {
    const pages = Array.from({ length: 9 }, (_, at) => page(`p${String(at)}`, at))
    expect(overCap(pages, 'maximum')).toEqual(['p8', 'p7', 'p6'])
    expect(overCap(pages, 'balanced')).toEqual([])
  })
  test('never the page on screen or any in a pane on screen, even over its count', () => {
    const pages = Array.from({ length: 9 }, (_, at) => page(`p${String(at)}`, at, { onScreen: at > 5 }))
    expect(overCap(pages, 'maximum')).toEqual(['p5', 'p4', 'p3'])
    const shown = Array.from({ length: 9 }, (_, at) => page(`p${String(at)}`, at, { onScreen: true }))
    expect(overCap(shown, 'maximum')).toEqual([])
  })
  test.each([
    ['playing', { playing: true }],
    ['acted in by an agent, in a call or waiting to notify', { busy: true }],
    ['typed into', { edited: true }],
    ['that does not say whether it was typed into', { edited: null }],
    ['private', { inPrivate: true }],
  ])('never one %s, by its time or its count', (_, more) => {
    expect(rest(page('a', 10 * 60, { frozen: true, ...more }), 'maximum').act).toBeNull()
    const pages = [page('a', 10 * 60, more), ...Array.from({ length: 6 }, (_, at) => page(`p${String(at)}`, at))]
    expect(overCap(pages, 'maximum')).not.toContain('a')
  })
  test('a page that has not said whether it was typed into is asked again before it is frozen', () => {
    const silent = page('a', 29, { edited: null })
    expect(rest(silent, 'maximum')).toEqual({ act: null, again: FROZEN_AFTER })
    expect(rest(silent, 'off').act).toBe('freeze')
  })
  test('a page that cannot be taken down yet is asked about again a freeze later', () => {
    expect(rest(page('a', 60, { frozen: true, edited: true }), 'maximum')).toEqual({
      act: null,
      again: FROZEN_AFTER,
    })
  })
})
test('a setting read back is one of the four, or nothing', () => {
  expect(['off', 'moderate', 'balanced', 'maximum'].every(isSaver)).toBe(true)
  expect(isSaver('on')).toBe(false)
  expect(isSaver(null)).toBe(false)
})
