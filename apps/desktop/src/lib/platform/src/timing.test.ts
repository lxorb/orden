import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settleUp, stillWriting, written } from '../../parting/src/api'
import {
  afterQuiet,
  atMoment,
  found,
  onceAFrame,
  oncePassed,
  retrying,
  sinceKept,
  sinceNow,
  waited,
  whenQuiet,
} from './api'
import { elapse } from '../../../../test/effects/settle'
import { signedIn } from '../../../../test/signed-in'
import { fakeSockets, newest } from '../../../../test/web-sockets'

const device = vi.hoisted(() => ({ mobile: false }))
vi.mock('./tauri', () => ({
  get isMobile() {
    return device.mobile
  },
}))

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
describe('a wait', () => {
  test('settles after the time asked for and not before', async () => {
    let landed = false
    const waiting = waited(50).then(() => (landed = true))
    await vi.advanceTimersByTimeAsync(49)
    expect(landed).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await waiting
    expect(landed).toBe(true)
  })
  test('with no time asked for is a turn of the loop', async () => {
    let landed = false
    const waiting = waited().then(() => (landed = true))
    expect(landed).toBe(false)
    await vi.advanceTimersByTimeAsync(0)
    await waiting
    expect(landed).toBe(true)
  })
})
test('how long has passed counts a sleep, and goes on when the clock is set back', async () => {
  const passed = sinceNow()
  vi.setSystemTime(Date.now() - 40 * 86_400_000)
  await elapse(3_000)
  expect(passed()).toBe(3_000)
  vi.setSystemTime(Date.now() + 41 * 86_400_000)
  expect(passed()).toBe(86_400_000 + 3_000)
})
test('how long a kept moment is past goes on when the clock is set back, and is over for one that lies ahead', async () => {
  let kept: string | null = null
  const passed = sinceKept(() => kept)
  expect(passed()).toBe(Infinity)
  kept = `${String(Date.now() - 5_000)} 30`
  expect(passed()).toBe(5_000)
  vi.setSystemTime(Date.now() - 2_000)
  await elapse(1_000)
  expect(passed()).toBe(6_000)
  expect(sinceKept(() => kept)()).toBe(4_000)
  expect(sinceKept(() => String(Date.now() + 500))()).toBe(0)
  vi.setSystemTime(Date.now() - 86_400_000)
  expect([passed(), sinceKept(() => kept)()]).toEqual([6_000, Infinity])
})
describe('a call for a moment on the clock', () => {
  test('comes once at that moment, however far off, and within a minute of waking from a sleep past it', async () => {
    const run = vi.fn()
    atMoment(Date.now() + 40 * 86_400_000, run)
    await elapse(40 * 86_400_000 - 1)
    expect(run).not.toHaveBeenCalled()
    await elapse(3_600_000)
    expect(run).toHaveBeenCalledTimes(1)
    atMoment(Date.now() + 3_600_000, run)
    vi.setSystemTime(Date.now() + 7_200_000)
    await elapse(60_000)
    expect(run).toHaveBeenCalledTimes(2)
  })
  test('comes as soon as the reader is back after a sleep past it, and once', async () => {
    const page = new EventTarget()
    vi.stubGlobal('window', page)
    const run = vi.fn()
    atMoment(Date.now() + 3_600_000, run)
    page.dispatchEvent(new Event('focus'))
    expect(run).not.toHaveBeenCalled()
    vi.setSystemTime(Date.now() + 7_200_000)
    page.dispatchEvent(new Event('focus'))
    expect(run).toHaveBeenCalledTimes(1)
    page.dispatchEvent(new Event('focus'))
    await elapse(120_000)
    expect(run).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
  test('of a length counts a sleep and is no longer for a clock set back meanwhile', async () => {
    const run = vi.fn()
    oncePassed(90_000, run)
    vi.setSystemTime(Date.now() - 86_400_000)
    await elapse(89_999)
    expect(run).not.toHaveBeenCalled()
    await elapse(1)
    expect(run).toHaveBeenCalledTimes(1)
    oncePassed(3_600_000, run)
    vi.setSystemTime(Date.now() + 7_200_000)
    await elapse(60_000)
    expect(run).toHaveBeenCalledTimes(2)
  })
  test('does not come once it is taken back', async () => {
    const run = vi.fn()
    const stop = atMoment(Date.now() + 90_000, run)
    await elapse(80_000)
    stop()
    await elapse(60_000)
    expect(run).not.toHaveBeenCalled()
  })
})
describe('a call that waits for quiet', () => {
  test('runs a waiting one at once when it is flushed', () => {
    let ran = 0
    const soon = afterQuiet(() => ran++, 100)
    soon()
    soon.flush()
    expect(ran).toBe(1)
    vi.advanceTimersByTime(1000)
    expect(ran).toBe(1)
  })
  test('is owed to the app going: a waiting one runs, a cancelled one does not, one that asks again ends', () => {
    let ran = 0
    let cancelled = 0
    let timed = 0
    const waiting = afterQuiet(() => {
      ran++
      waiting()
    }, 100)
    const dropped = afterQuiet(() => cancelled++, 100)
    const timer = whenQuiet(() => timed++, 100)
    waiting()
    dropped()
    dropped.cancel()
    timer()
    settleUp()
    expect([ran, cancelled, timed]).toEqual([1, 0, 0])
    waiting.cancel()
    timer.flush()
    expect(timed).toBe(1)
  })
  test('and the write it hands back is waited for', async () => {
    let done: () => void = () => undefined
    const soon = afterQuiet(() => new Promise<void>((go) => (done = go)), 100)
    soon()
    settleUp()
    expect(stillWriting()).toBe(true)
    done()
    await written()
    expect(stillWriting()).toBe(false)
  })
  test('one that fails as the app goes is reported, and the rest still run', () => {
    let ran = 0
    const reported = vi.fn()
    vi.stubGlobal('reportError', reported)
    const failure = new Error('disk full')
    const failing = afterQuiet(() => {
      throw failure
    }, 100)
    const after = afterQuiet(() => ran++, 100)
    failing()
    after()
    settleUp()
    expect(ran).toBe(1)
    expect(reported.mock.calls).toEqual([[failure]])
  })
  test('reads a delay that is worked out at each call', () => {
    let ran = 0
    let wait = 100
    const soon = afterQuiet(
      () => ran++,
      () => wait,
    )
    soon()
    vi.advanceTimersByTime(100)
    expect(ran).toBe(1)
    wait = 0
    soon()
    vi.advanceTimersByTime(0)
    expect(ran).toBe(2)
  })
  test('runs no later than its ceiling after the first call, however the calls go on', () => {
    let ran = 0
    const soon = afterQuiet(() => ran++, 100, 250)
    for (let at = 0; at < 4; at++) {
      soon()
      vi.advanceTimersByTime(60)
    }
    expect(ran).toBe(0)
    soon()
    vi.advanceTimersByTime(10)
    expect(ran).toBe(1)
  })
})
describe('a call that happens once a frame', () => {
  function frames() {
    let next = 1
    const waiting = new Map<number, () => void>()
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
      const id = next++
      waiting.set(id, run)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => waiting.delete(id))
    return {
      get asked() {
        return waiting.size
      },
      draw() {
        const held = [...waiting.values()]
        waiting.clear()
        for (const run of held) run()
      },
    }
  }
  test('runs once however many times it was asked for before the frame', () => {
    const screen = frames()
    let ran = 0
    const soon = onceAFrame(() => ran++)
    soon()
    soon()
    soon()
    expect(screen.asked).toBe(1)
    expect(ran).toBe(0)
    screen.draw()
    expect(ran).toBe(1)
  })
  test('asks for another frame once the last one has been drawn', () => {
    const screen = frames()
    let ran = 0
    const soon = onceAFrame(() => ran++)
    soon()
    screen.draw()
    soon()
    screen.draw()
    expect(ran).toBe(2)
  })
  test('drops the frame it was waiting on when it is cancelled', () => {
    const screen = frames()
    let ran = 0
    const soon = onceAFrame(() => ran++)
    soon()
    soon.cancel()
    expect(screen.asked).toBe(0)
    screen.draw()
    expect(ran).toBe(0)
  })
  test('is a turn of the loop where there are no frames', () => {
    let ran = 0
    const soon = onceAFrame(() => ran++)
    soon()
    soon()
    expect(ran).toBe(0)
    vi.advanceTimersByTime(0)
    expect(ran).toBe(1)
  })
})
describe('a call put off while the phone has the app in the background', () => {
  async function phone(mobile: boolean) {
    device.mobile = mobile
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    vi.stubGlobal('document', page)
    vi.resetModules()
    const { everyInFront, inFront } = await import('./api')
    const { Line } = await import('./late')
    const shown = (on: boolean) => {
      page.visibilityState = on ? 'visible' : 'hidden'
      page.dispatchEvent(new Event('visibilitychange'))
    }
    return { everyInFront, inFront, Line, shown }
  }
  test('runs when due while the app is in front', async () => {
    const { inFront } = await phone(true)
    let ran = 0
    inFront(() => ran++, 1000)
    await elapse(999)
    expect(ran).toBe(0)
    await elapse(1)
    expect(ran).toBe(1)
  })
  test('due while away, runs once, at once, when the app is back, and not before', async () => {
    const { inFront, shown } = await phone(true)
    let ran = 0
    inFront(() => ran++, 1000)
    shown(false)
    await elapse(60 * 60_000)
    shown(false)
    await elapse(1000)
    expect(ran).toBe(0)
    shown(true)
    shown(true)
    await elapse(0)
    expect(ran).toBe(1)
    await elapse(60 * 60_000)
    expect(ran).toBe(1)
  })
  test('due while away, runs then if something is owed as it falls due, however it was when it was put off', async () => {
    const { everyInFront, inFront, shown } = await phone(true)
    const ran = { once: 0, every: 0 }
    let owed = false
    const owing = () => owed
    inFront(() => ran.once++, 1000, owing)
    everyInFront(() => ran.every++, 1000, owing)
    shown(false)
    owed = true
    await elapse(2000)
    expect(ran).toEqual({ once: 1, every: 2 })
    owed = false
    await elapse(60_000)
    expect(ran).toEqual({ once: 1, every: 2 })
  })
  test('cancelled while it waits for the app, or by what the return runs first, it does not run', async () => {
    const { inFront, shown } = await phone(true)
    let ran = 0
    const waiting = inFront(() => ran++, 1000)
    const returning = inFront(() => ran++, 1000)
    shown(false)
    await elapse(1000)
    waiting()
    shown(true)
    returning()
    await elapse(60_000)
    expect(ran).toBe(0)
  })
  test('a line that fell while away is dialled again only once the app is back', async () => {
    const { Line, shown } = await phone(true)
    const made = fakeSockets()
    const ears = { opened: () => undefined, heard: () => undefined, closed: () => undefined }
    const line = new Line({ url: 'https://orden.test/v2/hub', signIn: signedIn('session') }, ears)
    shown(false)
    newest().up().ends()
    await elapse(60 * 60_000)
    expect(made).toHaveLength(1)
    shown(true)
    await elapse(0)
    expect(made).toHaveLength(2)
    line.close()
  })
  test('one that repeats runs once for all it missed while away, then in its time again, until it is stopped', async () => {
    const { everyInFront, shown } = await phone(true)
    let ran = 0
    const stop = everyInFront(() => ran++, 1000)
    await elapse(2000)
    expect(ran).toBe(2)
    shown(false)
    await elapse(60 * 60_000)
    expect(ran).toBe(2)
    shown(true)
    await elapse(0)
    expect(ran).toBe(3)
    await elapse(1000)
    expect(ran).toBe(4)
    stop()
    await elapse(60_000)
    expect(ran).toBe(4)
  })
  test('off a phone, runs when due though the window is hidden', async () => {
    const { inFront, shown } = await phone(false)
    let ran = 0
    inFront(() => ran++, 1000)
    shown(false)
    await elapse(1000)
    expect(ran).toBe(1)
  })
})
describe('what is tried again', () => {
  const WAITS = { first: 100, most: 400 }
  const failing = (hidden: boolean) => {
    const hearing = new Set<() => void>()
    const runs: number[] = []
    const start = Date.now()
    const retry = retrying(
      () => {
        runs.push(Date.now() - start)
        retry.again()
        retry.again()
      },
      { waits: WAITS, hidden: () => hidden, reached: (back) => (hearing.add(back), () => hearing.delete(back)) },
    )
    retry.now()
    return { runs, retry, back: () => [...hearing].forEach((one) => one()), hearing }
  }
  test.each([
    ['in front', false, [0, 100, 300, 700, 1100, 1500]],
    ['hidden', true, [0, 100, 300, 700, 1500, 3100]],
  ])('waits longer after each failure, one wait at a time, up to its most: %s', async (_name, hidden, runs) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const one = failing(hidden)
    await elapse(3100)
    expect(one.runs.slice(0, 6)).toEqual(runs)
  })
  test('goes at once and from the start when the network or the person is back, and ends with its owner', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const one = failing(false)
    await elapse(350)
    one.back()
    await elapse(100)
    one.retry.rest()
    one.back()
    await elapse(60_000)
    expect([one.runs, one.hearing.size]).toEqual([[0, 100, 300, 350, 450], 0])
  })
  const goneIn = (ms: number) => {
    const leaving = new AbortController()
    void waited(ms).then(() => leaving.abort())
    return leaving.signal
  }
  test.each([
    ['until it is there', () => ({}), 3, 'there'],
    ['as often as it may', () => ({ tries: 2 }), 2, null],
    ['as long as it may', () => ({ within: 50 }), 2, null],
    ['until its owner goes', () => ({ signal: goneIn(50) }), 1, null],
  ])('looks %s', async (_name, on, most, answer) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    let looks = 0
    const looked = found(() => (++looks === 3 ? 'there' : null), { waits: WAITS, ...on() })
    await elapse(5_000)
    expect([await looked, looks]).toEqual([answer, most])
  })
  test('what is thrown is not tried again', async () => {
    const look = vi.fn(() => Promise.reject(new Error('gone')))
    await expect(found(look)).rejects.toThrow('gone')
    await elapse(60_000)
    expect(look).toHaveBeenCalledTimes(1)
  })
})
