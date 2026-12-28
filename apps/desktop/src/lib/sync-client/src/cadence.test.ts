import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { comesBack, goesAway } from '../../../../test/away'
import { elapse } from '../../../../test/effects/settle'
import { Cadence, type Moment, NUDGE, nextPassIn, ONLINE_POLL, RETRY_MOST, ROUNDS_APART } from './cadence'

vi.mock('../../platform/src/api', async (original) =>
  (await import('../../../../test/away')).awayFrom(await original<typeof import('../../platform/src/api')>()),
)

function passes(owed = () => true, unsent = () => false) {
  const started: number[] = []
  const ends: (() => void)[] = []
  const fired: number[] = []
  let cadence: Cadence | null = null
  const made = new Cadence({
    run: () => {
      started.push(Date.now())
      return new Promise<void>((done) => ends.push(done))
    },
    owed,
    fire: () => {
      fired.push(Date.now())
      cadence?.go()
    },
    next: () => ROUNDS_APART,
    unsent,
  })
  cadence = made
  const end = async (after = 0) => {
    ends.shift()?.()
    await vi.advanceTimersByTimeAsync(after)
  }
  return { cadence: made, started, fired, end }
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(0)
})
afterEach(() => {
  vi.useRealTimers()
})
describe('a change to the tree (#2280)', () => {
  test('starts a pass at once, where words wait for the nudge', async () => {
    const { cadence, started } = passes()
    cadence.nudge()
    await vi.advanceTimersByTimeAsync(100)
    expect(started).toEqual([])
    cadence.go()
    expect(started).toEqual([100])
  })
  test('a nudge comes in its time, however often there is another', async () => {
    const { cadence, started, end } = passes(() => false)
    for (let at = 0; at < 8; at += 1) {
      cadence.nudge()
      await end(NUDGE / 4)
      await end()
    }
    expect(started).toEqual([NUDGE, 2 * NUDGE])
  })
  test('made during a pass starts the next one as that pass ends, not after the fallback', async () => {
    const { cadence, started, end } = passes()
    cadence.go()
    await vi.advanceTimersByTimeAsync(500)
    cadence.go()
    expect(started).toEqual([0])
    await vi.advanceTimersByTimeAsync(500)
    await end()
    expect(started).toEqual([0, 1000])
  })
  test('a nudge that comes during a pass keeps its time after that pass', async () => {
    const { cadence, started, end } = passes(() => false)
    cadence.go()
    cadence.nudge()
    await end(NUDGE)
    expect(started).toEqual([0, NUDGE])
  })
  test('a pass that left nothing owed waits as long as it was told', async () => {
    const { cadence, started, fired, end } = passes(() => false)
    cadence.go()
    cadence.go()
    await end()
    expect(started).toEqual([0])
    await vi.advanceTimersByTimeAsync(ROUNDS_APART)
    expect(fired).toEqual([ROUNDS_APART])
  })
  test('on a phone in the background, the next pass waits for the app to be back, and comes at once then', async () => {
    const { cadence, started, end } = passes(() => false)
    cadence.go()
    goesAway()
    await end()
    await elapse(60 * 60_000)
    expect(started).toEqual([0])
    comesBack()
    await elapse(0)
    expect(started).toEqual([0, 60 * 60_000])
  })
  test('on a phone in the background, a nudge still brings its pass, and so does what is left unsent', async () => {
    let unsent = true
    const { cadence, started, end } = passes(
      () => false,
      () => unsent,
    )
    goesAway()
    cadence.nudge()
    await elapse(NUDGE)
    expect(started).toEqual([NUDGE])
    await end()
    await elapse(ROUNDS_APART)
    expect(started).toEqual([NUDGE, NUDGE + ROUNDS_APART])
    unsent = false
    await end()
    await elapse(60 * 60_000)
    expect(started).toHaveLength(2)
    comesBack()
  })
})
describe('the next pass, with the hub not open (#2280)', () => {
  const still: Moment = {
    waiting: false,
    local: false,
    hubOpen: false,
    hidden: false,
    online: true,
    quiet: 0,
    failed: 0,
    vain: 0,
    sinceRound: 0,
  }
  const at = (online: boolean, hidden: boolean, quiet: number) =>
    nextPassIn({ ...still, hidden, online, quiet, failed: online ? 0 : quiet + 1 })
  test('saves that keep coming do not put off the round, which counts from the one before (lxorb/orden-issues#3257)', () => {
    const next = (sinceRound: number) => nextPassIn({ ...still, hubOpen: true, waiting: true, vain: 50, sinceRound })
    expect([0, ROUNDS_APART - 1_000, ROUNDS_APART, 9 * ROUNDS_APART].map(next)).toEqual([RETRY_MOST, 1_000, 0, 0])
  })
  test('comes within a few seconds while the account answers, however quiet it has been', () => {
    for (let quiet = 0; quiet <= 8; quiet += 1) expect(at(true, false, quiet)).toBe(ONLINE_POLL)
    expect(ONLINE_POLL).toBeLessThanOrEqual(5_000)
  })
  test('backs off only while the account cannot be reached, or the window is hidden', () => {
    expect(at(false, false, 8)).toBeGreaterThan(ONLINE_POLL)
    expect(at(true, true, 8)).toBeGreaterThan(ONLINE_POLL)
  })
  test('after a pass the account did not answer, tries again within seconds even with the hub thought open (#2321)', () => {
    for (const hubOpen of [true, false]) {
      const failed = (times: number, spread = 0) =>
        nextPassIn({ ...still, hubOpen, online: false, quiet: 8, failed: times }, spread)
      expect(failed(1)).toBe(2_000)
      expect(failed(9)).toBe(30_000)
      expect(failed(9, 1)).toBe(21_000)
    }
  })
  test.each([
    ['with the hub open', { hubOpen: true }, ROUNDS_APART, RETRY_MOST],
    ['with the hub closed', { hubOpen: false }, ONLINE_POLL, ONLINE_POLL],
    ['out of sight', { hubOpen: true, hidden: true }, ROUNDS_APART, ROUNDS_APART],
    ['signed out', { local: true }, ROUNDS_APART, ROUNDS_APART],
  ])('%s, what a pass could not send brings the next one forward, less each time', (_name, on, usual, most) => {
    const next = (vain: number) => nextPassIn({ ...still, ...on, waiting: vain > 0, vain })
    expect(next(0)).toBe(usual)
    expect([1, 2, 3, 5000].map(next)).toEqual([NUDGE, 2 * NUDGE, Math.min(4 * NUDGE, most), most])
  })
  test('signed out, waits long after a pass that went through, and tries a failed one again as it does signed in', () => {
    const signedOut = { ...still, local: true }
    expect(nextPassIn(signedOut)).toBe(ROUNDS_APART)
    expect([1, 2, 9].map((failed) => nextPassIn({ ...signedOut, failed }, 0))).toEqual([2_000, 4_000, 30_000])
  })
  test('with something unsent, a failing account is asked less and less often, hidden or not', () => {
    for (const hidden of [false, true]) {
      const waits = [1, 2, 3, 4, 5, 50].map((failed) =>
        nextPassIn({ ...still, waiting: true, hubOpen: true, hidden, online: false, failed }, 0),
      )
      expect(waits).toEqual([2_000, 4_000, 8_000, 16_000, 30_000, 30_000])
    }
  })
})
