import { portProvided } from '@orden/contracts'
import { describe, expect, test } from 'vitest'
import { deviceId, hubDeviceOf, madeDeviceId } from '../src/api'
describe('the hub stands on its own', () => {
  test('with no engine to ask, the device is the one this browser made for itself, and stays that', async () => {
    expect(portProvided('hub.device')).toBe(false)
    const made = await deviceId()
    expect(made).toMatch(/^[0-9a-f]{32}$/)
    expect(await deviceId()).toBe(made)
    expect(made).toBe(madeDeviceId(null))
  })
  test('the device an engine keeps is taken over the made one, unless it does not read as a device', () => {
    const kept = 'a'.repeat(32)
    expect(hubDeviceOf(kept, 'u1')).toBe(kept)
    expect(hubDeviceOf('not a device', 'u1')).toBe(madeDeviceId('u1'))
    expect(hubDeviceOf(null, 'u1')).toBe(madeDeviceId('u1'))
  })
})
