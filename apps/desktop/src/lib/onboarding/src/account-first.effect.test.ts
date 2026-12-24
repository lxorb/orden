import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  isNative: false,
}))
const KEY = 'orden:setup'
async function fresh() {
  vi.resetModules()
  const [{ account }, { gate }, { setup }] = await Promise.all([
    import('../../accounts/src/api'),
    import('./gate.svelte'),
    import('./setup-state.svelte'),
  ])
  return { account, gate, setup }
}
async function signIn(account: Awaited<ReturnType<typeof fresh>>['account']) {
  account.token = 'token'
  account.user = { id: 'one', email: 'one@example.com' } as never
  await settle()
}
beforeEach(() => localStorage.clear())
afterEach(() => localStorage.clear())
test('in a browser the setup waits for an account and what its sign-in asks, so trying Orden out opens the app at once', async () => {
  const { account, gate, setup } = await fresh()
  gate.awaitAccount()
  expect(gate.showing).toBe(false)
  expect(localStorage.getItem(KEY)).toBe('"waiting"')
  account.settling.begin('me')
  await signIn(account)
  expect(gate.showing).toBe(false)
  account.settling.done()
  await settle()
  expect(gate.showing).toBe(true)
  setup.resume()
  expect(setup.step).toBe('appearance')
})
test('still waits after a reload, and begins once the account signs in', async () => {
  localStorage.setItem(KEY, '"waiting"')
  const { account, gate } = await fresh()
  gate.restore()
  expect(gate.showing).toBe(false)
  await signIn(account)
  expect(gate.showing).toBe(true)
})
test('finished in one window, it closes in every other, and a step still taken there does not bring it back (lxorb/orden-issues#2704)', async () => {
  localStorage.setItem(KEY, JSON.stringify({ trail: ['appearance'], answers: {}, signedIn: true }))
  const windows = [await fresh(), await fresh()] as const
  for (const { gate, setup } of windows) {
    gate.restore()
    setup.resume()
  }
  const [one, other] = windows
  one.setup.finish()
  other.setup.next('appearance')
  expect(localStorage.getItem(KEY)).toBe('"done"')
  window.dispatchEvent(new StorageEvent('storage', { key: KEY }))
  expect(other.gate.showing).toBe(false)
})
test('never comes back to someone who finished it', async () => {
  localStorage.setItem(KEY, '"done"')
  const { account, gate } = await fresh()
  gate.awaitAccount()
  await signIn(account)
  expect(gate.showing).toBe(false)
})
