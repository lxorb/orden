import { beforeEach, describe, expect, test } from 'vitest'
import { IDLE_AFTER, INPUT_EVERY } from '../../platform/src/backoff'
import { Activity, readSystemInput, type SystemInput } from './activity'

let now: number
let system: SystemInput | null
let heard: (() => void) | null
let tick: (() => void) | null
function activity(): Activity {
  return new Activity({
    now: () => now,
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
beforeEach(() => {
  now = 1_000_000
  system = null
  heard = null
  tick = null
})
describe('activity', () => {
  test('goes idle five minutes after the last input, and comes back on the next', async () => {
    const one = activity()
    const said: boolean[] = []
    one.changed(() => said.push(one.active))
    one.start()
    now += IDLE_AFTER - INPUT_EVERY
    await one.check()
    expect(one.active).toBe(true)
    now += INPUT_EVERY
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
    now += IDLE_AFTER + 1
    system = { idleMs: 2_000 }
    await one.check()
    expect(one.active).toBe(true)
    now += IDLE_AFTER + 1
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
    now += IDLE_AFTER + 1
    tick?.()
    await Promise.resolve()
    await Promise.resolve()
    expect(one.active).toBe(false)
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
