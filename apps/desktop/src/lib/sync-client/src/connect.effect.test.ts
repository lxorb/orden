import { providePort } from '@orden/contracts'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { account } from '../../accounts/src/api'
import { connect } from './connect.svelte'
import { deviceActivity } from './here'
import { hub } from './hub.svelte'

providePort('sync.account', { user: null, signedIn: false, signIn: null } as never)
beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
test('what I am here as follows the hub and the keyboard', () => {
  connect()
  flushSync()
  expect(account.here).toBe('active')
  vi.advanceTimersByTime(5_000)
  expect(account.here).toBe('offline')
  hub.state = 'open'
  flushSync()
  expect(account.here).toBe('active')
  const activity = deviceActivity()
  activity.active = false
  activity.close()
  expect(account.here).toBe('away')
  activity.touched()
  expect(account.here).toBe('active')
  hub.state = 'off'
  flushSync()
  hub.state = 'connecting'
  flushSync()
  vi.advanceTimersByTime(4_000)
  hub.state = 'open'
  flushSync()
  vi.advanceTimersByTime(5_000)
  expect(account.here).toBe('active')
})
