import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

vi.mock('../../platform/src/api', () => ({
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
async function signIn(account: Awaited<ReturnType<typeof fresh>>['account'], who: object) {
  localStorage.setItem('orden:session', 'token')
  account.token = 'token'
  account.user = { email: 'one@example.com', ...who } as never
  await settle()
}
const NEW = { id: 'new', setupOwed: true }
const OLD = { id: 'old' }
const owed = () => localStorage.getItem('orden:setup-owed')
beforeEach(() => localStorage.clear())
afterEach(() => localStorage.clear())
test('in a browser the setup waits for an account, so trying Orden out opens the app at once', async () => {
  const { account, gate, setup } = await fresh()
  gate.restore()
  expect(gate.showing).toBe(false)
  await signIn(account, NEW)
  expect(gate.showing).toBe(true)
  setup.resume()
  expect(setup.step).toBe('appearance')
})
test('an account that has answered is never asked, whatever this device holds', async () => {
  for (const kept of [null, '"waiting"', '"left"', JSON.stringify({ step: 'heard', trail: ['heard'], answers: {} })]) {
    localStorage.clear()
    if (kept) localStorage.setItem(KEY, kept)
    const { account, gate } = await fresh()
    gate.restore()
    await signIn(account, OLD)
    expect(gate.showing, String(kept)).toBe(false)
    expect(owed(), String(kept)).toBeNull()
  }
})
test('the answer is kept for the account until its server has it, so it is not asked again here and another one is', async () => {
  const { account, gate, setup } = await fresh()
  gate.restore()
  await signIn(account, NEW)
  setup.resume()
  setup.finish()
  expect(owed()).toContain('"new":{"patch":{"setupOwed":false}')
  await account.signOut()
  await signIn(account, NEW)
  expect(gate.showing).toBe(false)
  await account.signOut()
  await signIn(account, { id: 'other', setupOwed: true })
  expect(gate.showing).toBe(true)
  setup.resume()
  expect(setup.step).toBe('appearance')
})
test('an answer still on its way closes what another account left open here, and holds once it has arrived', async () => {
  const { account, gate, setup } = await fresh()
  gate.restore()
  await signIn(account, NEW)
  setup.resume()
  setup.finish()
  await account.signOut()
  await signIn(account, { id: 'other', setupOwed: true })
  setup.resume()
  setup.next(setup.step)
  await account.signOut()
  await signIn(account, NEW)
  expect([gate.showing, gate.kept]).toEqual([false, 'done'])
  localStorage.removeItem('orden:setup-owed')
  account.user = { ...NEW, email: 'one@example.com', name: 'Ann' }
  await settle()
  expect(gate.showing).toBe(false)
})
test('answered before there was an account, it is answered for the account made after', async () => {
  localStorage.setItem(KEY, '"done"')
  const { account, gate } = await fresh()
  gate.restore()
  await signIn(account, NEW)
  expect(gate.showing).toBe(false)
  expect(owed()).toContain('"setupOwed":false')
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
