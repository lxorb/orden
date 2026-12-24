import { beforeEach, describe, expect, test, vi } from 'vitest'

interface Held {
  os: string
  system: Record<string, unknown>
  calls: [string, unknown][]
  answer: (command: string) => Promise<unknown>
}
const held: Held = vi.hoisted(() => ({ os: 'ios', system: {}, calls: [], answer: () => Promise.resolve(null) }))
vi.mock('../../platform/src/api', () => ({
  platform: () => held.os,
  method: (name: string) => held.system[name],
}))
vi.mock('../../crate/src/api', () => ({
  asked: (command: string, args?: unknown) => {
    held.calls.push([command, args])
    return held.answer(command)
  },
}))
const { alarmsHere, REMINDERS_PLUGIN } = await import('./alarms')
const PLAN = { reminders: [{ id: 't1', at: 1_764_748_800_000, title: 'Pay rent', body: 'Due today' }], words: {} }
beforeEach(() => {
  held.os = 'ios'
  held.system = {}
  held.calls = []
  held.answer = () => Promise.resolve(null)
})
describe('the reminders of a phone', () => {
  test('on an iPhone go to the plugin as the plan itself, with no word, and a refusal comes back', async () => {
    const alarms = alarmsHere()
    expect(alarms?.worded).toBe(false)
    await alarms?.plan('', JSON.stringify(PLAN))
    expect(held.calls).toEqual([[`plugin:${REMINDERS_PLUGIN}|schedule`, PLAN]])
    held.answer = () => Promise.reject(new Error('a reminder could not be scheduled'))
    await expect(alarms?.plan('', JSON.stringify(PLAN))).rejects.toThrow('could not be scheduled')
  })
  test('on Android go to the activity with its word, as before', async () => {
    const told: string[][] = []
    held.os = 'android'
    held.system = {
      reminders: (word: string, json: string) => told.push([word, json]),
    }
    const alarms = alarmsHere()
    expect(alarms?.worded).toBe(true)
    await alarms?.plan('w', '{"reminders":[]}')
    expect(told).toEqual([['w', '{"reminders":[]}']])
    expect(held.calls).toEqual([])
  })
  test('nowhere else', () => {
    held.os = 'macos'
    expect(alarmsHere()).toBeUndefined()
    held.os = 'android'
    expect(alarmsHere()).toBeUndefined()
  })
})
