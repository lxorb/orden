import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Windows } from '../../platform/src/api'
import { Activity, IDLE_AFTER, INPUT_EVERY, listenForInput, readSystemInput, type SystemInput } from './activity'

let system: SystemInput | null
let heard: (() => void) | null
let tick: (() => void) | null
function activity(): Activity {
  return new Activity({
    system: () => Promise.resolve(system),
    listen: (run) => {
      heard = run
      return () => {
        heard = null
      }
    },
    every: (_ms, run) => {
      tick = run
      return () => {
        tick = null
      }
    },
  })
}
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  system = null
  heard = null
  tick = null
})
describe('activity', () => {
  test('goes idle two minutes after the last input, and comes back on the next', async () => {
    const one = activity()
    const said: boolean[] = []
    one.changed(() => said.push(one.active))
    one.start()
    later(IDLE_AFTER - INPUT_EVERY)
    await one.check()
    expect(one.active).toBe(true)
    later(INPUT_EVERY)
    await one.check()
    expect(one.active).toBe(false)
    heard?.()
    expect(one.active).toBe(true)
    await one.check()
    expect(said).toEqual([false, true])
  })
  test('counts what the system hears anywhere on the computer, web pages and other apps alike', async () => {
    const one = activity()
    one.start()
    later(IDLE_AFTER + 1)
    system = { idleMs: 2_000 }
    await one.check()
    expect(one.active).toBe(true)
    later(IDLE_AFTER + 1)
    system = { idleMs: IDLE_AFTER + 1 }
    await one.check()
    expect(one.active).toBe(false)
  })
  test('closed to the tray stays closed until Orden is used again, whatever the computer hears', async () => {
    const one = activity()
    const said: boolean[] = []
    one.changed(() => said.push(one.closed))
    one.start()
    one.close()
    system = { idleMs: 0 }
    await one.check()
    expect(one.closed).toBe(true)
    heard?.()
    expect(one.closed).toBe(false)
    expect(said).toEqual([true, false])
  })
  test('checks on its own clock once started, and stops', async () => {
    const one = activity()
    const stop = one.start()
    later(IDLE_AFTER + 1)
    tick?.()
    await vi.waitFor(() => expect(one.active).toBe(false))
    stop()
    expect(tick).toBeNull()
    expect(heard).toBeNull()
  })
})
test('the system’s answer is read, and anything else is nothing', () => {
  expect(readSystemInput({ idleMs: 5, front: true })).toEqual({ idleMs: 5 })
  expect(readSystemInput(null)).toBeNull()
  expect(readSystemInput({ idleMs: '5', front: true })).toBeNull()
})
test('what a person does in one window is told to the others, at most once a second, and heard from them', async () => {
  const window = new EventTarget()
  vi.stubGlobal('window', window)
  const other = new Windows(() => new BroadcastChannel('orden:windows'))
  let told = 0
  other.hear('input', () => (told += 1))
  const here = vi.fn()
  const stop = listenForInput(here)
  for (let at = 0; at < 20; at += 1) window.dispatchEvent(new Event('keydown'))
  await vi.waitFor(() => expect(told).toBe(1))
  expect(here).toHaveBeenCalledTimes(1)
  other.ring('input')
  await vi.waitFor(() => expect(here).toHaveBeenCalledTimes(2))
  stop()
})
