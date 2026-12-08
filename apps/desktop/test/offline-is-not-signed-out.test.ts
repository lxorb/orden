import { afterEach, expect, test, vi } from 'vitest'
import { memoryStorage } from './disk'

vi.stubGlobal('localStorage', memoryStorage())
const { account } = await import('../src/lib/accounts/src/api')
const { accountRows } = await import('../src/lib/settings/src/account-rows')
const { places } = await import('../src/lib/settings/src/places')
afterEach(() => {
  account.token = null
})
const offered = () => [...accountRows({} as MouseEvent, []), ...places()].flatMap((one) => (one ? [one.label] : []))
test('the account menu and settings search offer to sign in only while signed out (lxorb/orden-issues#1722)', () => {
  expect(offered().filter((label) => label === 'Sign in')).toHaveLength(2)
  account.token = 'session'
  expect(offered()).not.toContain('Sign in')
})
