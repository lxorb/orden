import { newKeyring } from '@orden/pass/keys'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { closed, draw, landed, target, until } from '../test/drawn'
import { pass } from '../test/opened'
import type { Account } from '../../accounts/src/routes'
import { idle } from '../../../../test/effects/settle'

vi.mock('../../gates/src/api', async (original) => ({
  ...(await original<typeof import('../../gates/src/api')>()),
  passOn: () => true,
}))
const { account } = await import('../../accounts/src/account.svelte')
const PassTab = (await import('./PassTab.svelte')).default
let setupSeen = 0
const watcher = new MutationObserver(() => {
  if (target.textContent.includes('Set up Pass')) setupSeen++
})
function signedInAs(id: string): void {
  account.token = `token-${id}`
  account.user = { id, email: `${id}@example.com` } as Account
  flushSync()
}
beforeEach(async () => {
  pass.accountHeard(null)
  signedInAs('ada')
  await pass.start()
  setupSeen = 0
  landed()
  watcher.observe(target, { childList: true, subtree: true, characterData: true })
  draw(PassTab, { tab: null, focused: true })
})
afterEach(() => {
  watcher.disconnect()
  closed()
})
describe('Pass before the account has answered', () => {
  test('waits instead of offering setup while the account is unheard', async () => {
    await idle(200)
    expect(pass.state).toBe('loading')
    expect(target.querySelector('input[type=password]')).toBeNull()
    expect(setupSeen).toBe(0)
  })
  test('offers setup once the account answered without a vault', async () => {
    pass.accountHeard('ada')
    await until(() => pass.state === 'new', 'the setup screen')
    expect(target.textContent).toContain('Set up Pass')
  })
  test('waits again for another account, then opens to its lock, never setup', async () => {
    pass.accountHeard('ada')
    await until(() => pass.state === 'new', 'the setup screen')
    signedInAs('grace')
    await until(() => pass.state === 'loading', 'waiting for the other account')
    setupSeen = 0
    await idle(200)
    expect(setupSeen).toBe(0)
    const { keyring } = await newKeyring('hers', { m: 64, t: 1, p: 1 })
    await pass.exclusive(() =>
      Promise.resolve({ change: { keyring: { keyring, rev: 1, pending: false } }, answer: null }),
    )
    pass.accountHeard('grace')
    await until(() => pass.state === 'locked', 'the lock')
    await idle(200)
    expect(pass.state).toBe('locked')
    expect(setupSeen).toBe(0)
  })
})
