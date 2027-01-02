import { describe, expect, test } from 'vitest'
import { longAgo } from '../../platform/src/api'
import { QUIET_AFTER, isSaver, overCap, rest, type Resting, SAVING } from './resting'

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
    loading: false,
    playing: false,
    heard: longAgo,
    inPrivate: false,
  }
  return { id, busy, page: { ...quiet, looked: () => minutes * MINUTES, edited: false, ...more } }
}
describe('with Memory saver off, which is where it starts', () => {
  test('a page is never taken down, however long it is out of sight, and nothing waits for it', () => {
    for (const minutes of [0, 5, 10 * 60]) expect(rest(page('a', minutes), 'off')).toEqual({ park: false, again: null })
  })
  test('nor for how many are running', () => {
    const many = Array.from({ length: 40 }, (_, at) => page(`p${String(at)}`, at))
    expect(overCap(many, 'off')).toEqual([])
  })
})
describe('with Memory saver on', () => {
  test('a page out of sight is parked after its strength’s time and asked about again then', () => {
    expect(rest(page('a', 29), 'maximum')).toEqual({ park: false, again: MINUTES })
    expect(rest(page('a', 30), 'maximum')).toEqual({ park: true, again: QUIET_AFTER })
  })
  test('each strength waits as long as it says', () => {
    expect(rest(page('a', 5 * 60), 'moderate').park).toBe(false)
    expect(rest(page('a', 6 * 60), 'moderate').park).toBe(true)
    expect(rest(page('a', 3 * 60), 'balanced').park).toBe(false)
    expect(rest(page('a', 4 * 60), 'balanced').park).toBe(true)
    expect(SAVING.moderate.after).toBe(6 * HOURS)
  })
  test('a page heard more than five minutes ago is quiet', () => {
    expect(rest(page('a', 60, { heard: () => 6 * MINUTES }), 'maximum').park).toBe(true)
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
    ['heard two minutes ago', { heard: () => 2 * MINUTES }],
    ['loading', { loading: true }],
    ['on screen', { onScreen: true }],
    ['acted in by an agent, in a call or waiting to notify', { busy: true }],
    ['typed into', { edited: true }],
    ['that does not say whether it was typed into', { edited: null }],
    ['private', { inPrivate: true }],
  ])('never one %s, by its time or its count, and it is asked about again', (_, more) => {
    expect(rest(page('a', 10 * 60, more), 'maximum')).toEqual({ park: false, again: QUIET_AFTER })
    const pages = [page('a', 10 * 60, more), ...Array.from({ length: 6 }, (_, at) => page(`p${String(at)}`, at))]
    expect(overCap(pages, 'maximum')).not.toContain('a')
  })
})
test('a setting read back is one of the four, or nothing', () => {
  expect(['off', 'moderate', 'balanced', 'maximum'].every(isSaver)).toBe(true)
  expect(isSaver('on')).toBe(false)
  expect(isSaver(null)).toBe(false)
})
