import { expect, test, vi } from 'vitest'
import { deviceCan, deviceSays } from '../src/api'

const machine = vi.hoisted(() => ({ asked: [] as string[], can: null as boolean | null }))
vi.mock('../../platform/src/api', async (actual) => ({
  ...(await actual<object>()),
  isMobile: false,
  invoke: (command: string) => {
    machine.asked.push(command)
    if (machine.can === null) return Promise.reject(new Error('no answer'))
    return Promise.resolve(command === 'owner_can' ? machine.can : true)
  },
}))

test('a device that gave no answer is asked again, and its owner only once it can tell', async () => {
  expect(await deviceSays('Unlock')).toBe(false)
  expect(machine.asked).toEqual(['owner_can'])
  machine.can = true
  expect(await deviceCan()).toBe(true)
  expect(await deviceSays('Unlock')).toBe(true)
  expect(machine.asked).toEqual(['owner_can', 'owner_can', 'owner_check'])
})
