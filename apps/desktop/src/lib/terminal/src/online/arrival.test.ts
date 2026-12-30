import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Arrival, BOOT_PATIENCE, CONNECTING, PATIENCE } from './arrival.svelte'
import { heldLine } from '../../../online-link/src/api'
import { refusalWords } from './words'

const clock = { pass: (ms: number) => vi.advanceTimersByTime(ms) }
function arriving() {
  const arrival = new Arrival()
  arrival.begin()
  return { clock, arrival }
}
beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
describe('an online terminal on its way to its screen', () => {
  test('says what it waits on: the socket, the machine starting, the screen put back', () => {
    const { arrival } = arriving()
    expect(arrival.status).toEqual({ waiting: 'Connecting…' })
    arrival.linkedNow(true)
    arrival.machine('asleep', 'idle')
    expect(arrival.status).toEqual(CONNECTING)
    arrival.machine('starting')
    expect(arrival.status).toEqual({ waiting: 'Starting machine…' })
    arrival.machine('awake')
    expect(arrival.status).toEqual({ waiting: 'Restoring…' })
    arrival.arrived()
    expect(arrival.failure).toBeNull()
  })
  test('a machine asleep again after starting is a boot that failed, with Try again', () => {
    const { arrival } = arriving()
    arrival.linkedNow(true)
    arrival.machine('asleep', 'restart')
    expect(arrival.failure).toBeNull()
    arrival.machine('starting')
    arrival.machine('asleep', 'restart')
    expect(arrival.status).toEqual({ stuck: 'Your machine could not start', act: 'Try again' })
    arrival.begin()
    expect(arrival.status).toEqual(CONNECTING)
  })
  test('a machine that slept before its screen came did start', () => {
    const { arrival } = arriving()
    arrival.linkedNow(true)
    arrival.machine('starting')
    arrival.machine('awake')
    arrival.machine('asleep', 'idle')
    expect(arrival.status).toEqual({ stuck: 'Could not reach your machine', act: 'Try again' })
  })
  test('a boot stopped by the month or the service says which', () => {
    const { arrival } = arriving()
    arrival.linkedNow(true)
    arrival.machine('starting')
    arrival.machine('asleep', 'allowance')
    expect(arrival.failure).toBe(refusalWords('allowance'))
  })
  test('a screen arriving after a failure ends it all the same', () => {
    const { arrival } = arriving()
    arrival.fail('Online terminals are paused for now')
    arrival.arrived()
    expect(arrival.failure).toBeNull()
  })
  test('gives up after a stretch of silence, and each word from the socket resets it', () => {
    const { clock, arrival } = arriving()
    clock.pass(PATIENCE - 1)
    arrival.linkedNow(true)
    clock.pass(PATIENCE - 1)
    arrival.machine('starting')
    clock.pass(BOOT_PATIENCE - 1)
    expect(arrival.failure).toBeNull()
    clock.pass(1)
    expect(arrival.status).toEqual({ stuck: 'Could not reach your machine', act: 'Try again' })
  })
  test('a live terminal whose machine starts again waits for it once more', () => {
    const { clock, arrival } = arriving()
    arrival.linkedNow(true)
    arrival.arrived()
    clock.pass(PATIENCE * 2)
    arrival.machine('starting')
    expect(arrival.here).toBe(true)
    clock.pass(5000)
    expect(arrival.status).toEqual({ waiting: 'Starting machine…' })
    arrival.machine('asleep', 'restart')
    expect(arrival.status).toEqual({ stuck: 'Your machine could not start', act: 'Try again' })
  })
  test('never gives up on a terminal whose screen is here, until its socket drops', () => {
    const { clock, arrival } = arriving()
    arrival.linkedNow(true)
    arrival.arrived()
    arrival.heard()
    clock.pass(PATIENCE * 2)
    expect(arrival.failure).toBeNull()
    arrival.linkedNow(false)
    expect(arrival.status).toEqual(CONNECTING)
    clock.pass(PATIENCE)
    expect(arrival.failure).toBe('Could not reach your machine')
  })
  test('stops waiting when the tab goes', () => {
    const { clock, arrival } = arriving()
    arrival.stop()
    clock.pass(PATIENCE)
    expect(arrival.failure).toBeNull()
  })
})
describe('the refusal lines', () => {
  test('each refusal a wait can end with has its own line', () => {
    const lines = (['list', 'allowance', 'budget', 'flag', 'gone', 'signed-out'] as const).map((why) =>
      refusalWords(why),
    )
    expect(lines).toEqual([
      'Online terminals are not open to your account yet',
      'This month’s online hours are used',
      'Online terminals are paused for now',
      'This machine is stopped',
      'This terminal is gone',
      'Sign in to use an online terminal',
    ])
    expect(refusalWords('off')).toBe(refusalWords('budget'))
  })
})
describe('a terminal whose session is gone', () => {
  test('ends the wait for good, with no Try again, and a new wait forgets it', () => {
    const { clock, arrival } = arriving()
    arrival.fail(refusalWords('gone'), true)
    expect(arrival.status).toEqual({ stuck: 'This terminal is gone', act: 'New online terminal' })
    arrival.heard()
    clock.pass(BOOT_PATIENCE)
    expect(arrival.status).toEqual({ stuck: 'This terminal is gone', act: 'New online terminal' })
    arrival.begin()
    expect(arrival.status).toEqual(CONNECTING)
    arrival.fail('Could not reach your machine')
    expect(arrival.status).toEqual({ stuck: 'Could not reach your machine', act: 'Try again' })
  })
})
describe('an online terminal another device holds (issue 1055)', () => {
  test('says who and since when, and is no wait that runs out', () => {
    const { clock, arrival } = arriving()
    arrival.linkedNow(true)
    const since = new Date(2026, 10, 3, 14, 5).getTime()
    arrival.held({ by: 'Emil’s phone', since, taken: false })
    const held = { stuck: expect.stringMatching(/^Open on Emil’s phone since /) as string, act: 'Take over' }
    expect(arrival.status).toEqual(held)
    clock.pass(PATIENCE * 10)
    arrival.heard()
    expect(arrival.failure).toBeNull()
    expect(arrival.status).toEqual(held)
  })
  test('taken from this one says by whom; handed back, it waits for its screen', () => {
    const { arrival } = arriving()
    arrival.held({ by: 'Laptop', since: 1, taken: true })
    expect(arrival.status).toEqual({ stuck: 'Taken over by Laptop', act: 'Take back' })
    arrival.unheld()
    expect(arrival.status).toEqual(CONNECTING)
    arrival.arrived()
    expect(arrival.holder).toBeNull()
  })
  test('gone while it is held is said, rather than who held it', () => {
    const { arrival } = arriving()
    arrival.held({ by: 'Laptop', since: 1, taken: false })
    arrival.fail('This terminal is gone', true)
    expect(arrival.status).toEqual({ stuck: 'This terminal is gone', act: 'New online terminal' })
    expect(arrival.holder).toBeNull()
  })
  test('a device with no name is another device, and a drop forgets who held it', () => {
    const { arrival } = arriving()
    arrival.held({ by: '', since: 1, taken: true })
    expect(arrival.status).toEqual({ stuck: 'Taken over by another device', act: 'Take back' })
    arrival.linkedNow(false)
    expect(arrival.status).toEqual(CONNECTING)
  })
  test('says the day as well where it was taken before today', () => {
    const now = new Date(2026, 10, 3, 9).getTime()
    const today = heldLine({ by: 'Phone', since: now - 60_000, taken: false }, now)
    const before = heldLine({ by: 'Phone', since: now - 2 * 86_400_000, taken: false }, now)
    expect(before.length).toBeGreaterThan(today.length)
  })
})
