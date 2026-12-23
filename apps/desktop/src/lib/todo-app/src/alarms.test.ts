import { beforeEach, describe, expect, test, vi } from 'vitest'

interface Held {
  os: string
  system: Record<string, unknown>
  calls: [string, unknown][]
  answer: (command: string) => Promise<unknown>
}
const held: Held = vi.hoisted(() => ({ os: 'ios', system: {}, calls: [], answer: () => Promise.resolve(null) }))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  platform: () => held.os,
  method: (name: string) => held.system[name],
  invoke: (command: string, args?: unknown) => {
    held.calls.push([command, args])
    return held.answer(command)
  },
}))
const { alarmsHere, PAGE_CALLS, REMINDERS_PLUGIN } = await import('./alarms')
const PLAN = { reminders: [{ id: 't1', at: 1_764_748_800_000, title: 'Pay rent', body: 'Due today' }], words: {} }
beforeEach(() => {
  held.os = 'ios'
  held.system = {}
  held.calls = []
  held.answer = () => Promise.resolve(null)
})
describe('the reminders of a phone', () => {
  test('on an iPhone go to the plugin as the plan itself, with no word', () => {
    const alarms = alarmsHere()
    expect(alarms?.worded).toBe(false)
    alarms?.plan('', JSON.stringify(PLAN))
    expect(held.calls).toEqual([[`plugin:${REMINDERS_PLUGIN}|schedule`, PLAN]])
  })
  test('on an iPhone hand back the presses the plugin kept, and none when it fails', async () => {
    const presses = '[{"act":"done","path":"t1"}]'
    held.answer = () => Promise.resolve(presses)
    expect(await alarmsHere()?.taken('')).toBe(presses)
    expect(held.calls).toEqual([[`plugin:${REMINDERS_PLUGIN}|taken`, undefined]])
    held.answer = () => Promise.reject(new Error('Plugin orden-phone-reminders not initialized'))
    expect(await alarmsHere()?.taken('')).toBe('[]')
    held.answer = () => Promise.resolve({ not: 'a string' })
    expect(await alarmsHere()?.taken('')).toBe('[]')
  })
  test('a plan that is not an object is not sent, and a refused one is let go', async () => {
    alarmsHere()?.plan('', 'not json')
    alarmsHere()?.plan('', '[]')
    expect(held.calls).toEqual([])
    held.answer = () => Promise.reject(new Error('not allowed by ACL'))
    alarmsHere()?.plan('', JSON.stringify(PLAN))
    await Promise.resolve()
    expect(held.calls).toHaveLength(1)
  })
  test('on Android go to the activity with its word, as before', async () => {
    const told: string[][] = []
    held.os = 'android'
    held.system = {
      reminders: (word: string, json: string) => told.push([word, json]),
      remindersTaken: (word: string) => `[{"act":"open","path":"${word}"}]`,
    }
    const alarms = alarmsHere()
    expect(alarms?.worded).toBe(true)
    alarms?.plan('w', '{"reminders":[]}')
    expect(told).toEqual([['w', '{"reminders":[]}']])
    expect(await alarms?.taken('w')).toBe('[{"act":"open","path":"w"}]')
    expect(held.calls).toEqual([])
  })
  test('nowhere else', () => {
    held.os = 'macos'
    expect(alarmsHere()).toBeUndefined()
    held.os = 'android'
    expect(alarmsHere()).toBeUndefined()
  })
  test('the page calls only what Orden Todo grants', () => {
    expect([...PAGE_CALLS]).toEqual(['schedule', 'taken'])
  })
})
