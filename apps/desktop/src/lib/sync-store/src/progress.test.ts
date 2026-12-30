import { describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { account } from '../../accounts/src/api'
import type { Missing } from '../../sync-client/src/api'
import { type Status, sync } from './api'
import { type Bringing, next, progress } from './late'

const done = (one: Bringing) => one.most - one.stuck - one.left
const dice = (seed: number) => {
  let at = seed
  return (most: number) => (at = (at * 48271) % 2147483647) % most
}
const run = (...looks: [Status, number, boolean][]) =>
  looks.reduce<Bringing | null>((was, [status, left, whole]) => next(was, status, { left, stuck: 0, whole }), null)

describe('how far a sync has come', () => {
  test('never runs backwards and never passes its end, whatever comes, goes and breaks off meanwhile', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const roll = dice(seed)
      let was: Bringing | null = null
      for (let look = 0; look < 60; look += 1) {
        const left = roll(400)
        const stuck = roll(3) ? 0 : roll(90)
        const now = next(was, roll(5) ? 'syncing' : 'offline', roll(9) ? { left, stuck, whole: roll(3) > 0 } : null)
        if (was && now) {
          expect(done(now)).toBeGreaterThanOrEqual(done(was))
          expect(now.most).toBeGreaterThanOrEqual(was.most)
          expect(now.known || !was.known || !now.left).toBe(true)
        }
        if (now) expect(now.most - now.stuck - done(now)).toBe(now.left)
        was = now
      }
    }
  })
  test('ends when nothing is missing in any space, and not while a space is still unheard', () => {
    expect(run(['syncing', 300, true], ['syncing', 0, true])).toBeNull()
    expect(run(['syncing', 300, false], ['syncing', 0, false])).toMatchObject({ most: 300, left: 0, known: false })
  })
  test('gives no whole while nothing is left and a space is still unheard, as that would say all is here', () => {
    expect(run(['syncing', 300, true], ['syncing', 0, false])?.known).toBe(false)
    expect(run(['syncing', 300, true], ['syncing', 40, false])?.known).toBe(true)
  })
  test('takes what will not come off the whole, not into what is done, and ends without it', () => {
    const was = next(null, 'syncing', { left: 300, stuck: 0, whole: true })
    const now = next(was, 'syncing', { left: 200, stuck: 40, whole: true })
    expect(now && [done(now), now.most - now.stuck]).toEqual([60, 260])
    expect(next(now, 'syncing', { left: 0, stuck: 40, whole: true })).toBeNull()
  })
  test('counts what is added meanwhile to the whole, not off what is done', () => {
    expect(run(['syncing', 300, true], ['syncing', 100, true], ['syncing', 150, true])).toMatchObject({
      most: 350,
      left: 150,
    })
  })
  test('says it is cut off until something comes again, not at each try', () => {
    const cut = run(['syncing', 300, true], ['offline', 200, true], ['syncing', 200, true])
    expect(cut?.cut).toBe(true)
    expect(next(cut, 'syncing', { left: 150, stuck: 0, whole: true })?.cut).toBe(false)
  })
  test('is shown from a hundred missing on, not for fewer, and not beside an error', async () => {
    vi.useFakeTimers()
    account.token = 'session'
    const status = vi.spyOn(sync, 'status', 'get').mockReturnValue('syncing')
    const missing = vi.spyOn(sync, 'missing')
    const shown = async (left: number, stuck: number) => {
      missing.mockResolvedValue({ left, stuck, whole: true })
      await elapse(600)
      return progress.shown
    }
    const stop = progress.follow()
    try {
      expect(await shown(99, 0)).toBeNull()
      expect(await shown(99, 30)).toBeNull()
      expect(await shown(100, 30)).toEqual({ done: 0, most: 100, offline: false })
      status.mockReturnValue('error')
      expect(await shown(90, 30)).toBeNull()
      status.mockReturnValue('syncing')
      expect(await shown(90, 30)).toEqual({ done: 10, most: 100, offline: false })
    } finally {
      stop()
      vi.useRealTimers()
      vi.restoreAllMocks()
    }
  })
  test.each(['away', 'shown', 'late'])(
    'counts anew for the next sign-in, whether the notice of the one before was %s (lxorb/orden-issues#3429)',
    async (how) => {
      vi.useFakeTimers()
      account.token = 'ana'
      vi.spyOn(sync, 'status', 'get').mockReturnValue('syncing')
      const missing = vi.spyOn(sync, 'missing').mockResolvedValue({ left: 700, stuck: 0, whole: true })
      const stop = progress.follow()
      try {
        await elapse(600)
        missing.mockResolvedValue({ left: 500, stuck: 0, whole: true })
        await elapse(500)
        expect(progress.shown).toEqual({ done: 200, most: 700, offline: false })
        if (how === 'away') progress.putAway()
        let answer: (value: Missing) => void = () => undefined
        if (how === 'late') missing.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
        await elapse(500)
        account.token = 'ben'
        expect(progress.shown).toBeNull()
        answer({ left: 500, stuck: 0, whole: true })
        await elapse(10)
        expect(progress.shown).toBeNull()
        missing.mockResolvedValue({ left: 421, stuck: 0, whole: true })
        await elapse(500)
        expect(progress.shown).toEqual({ done: 0, most: 421, offline: false })
      } finally {
        stop()
        vi.useRealTimers()
        vi.restoreAllMocks()
      }
    },
  )
  test('stays put away for the whole of the sync, and not for the next one', () => {
    const away = { most: 300, left: 200, stuck: 0, known: true, cut: false, away: true }
    expect(next(away, 'offline', { left: 900, stuck: 0, whole: false })?.away).toBe(true)
    expect(next(next(away, 'idle', null), 'syncing', { left: 900, stuck: 0, whole: true })?.away).toBe(false)
  })
})
