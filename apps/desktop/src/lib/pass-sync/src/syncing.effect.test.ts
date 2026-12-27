import { afterEach, expect, test, vi } from 'vitest'
import { comesBack, goesAway } from '../../../../test/away'
import { elapse } from '../../../../test/effects/settle'

const fake = vi.hoisted(() => ({
  syncOnce: vi.fn(),
  account: { user: { id: 'u1', email: 'ada@example.com' }, me: { stands: () => true }, forgetWithSession: vi.fn() },
  pass: {
    state: 'open',
    items: [],
    conflict: false,
    start: vi.fn(),
    accountHeard: vi.fn(),
    lock: vi.fn(),
    onLocalChange: vi.fn(),
    backfillTrust: vi.fn(() => Promise.resolve({ changed: false, whole: true })),
    renewKeys: vi.fn(() => Promise.resolve(false)),
  },
  hub: { device: 'device', on: vi.fn(), opened: vi.fn() },
}))
vi.mock('../../accounts/src/account.svelte', () => ({ account: fake.account }))
vi.mock('../../platform/src/api', async (original) =>
  (await import('../../../../test/away')).awayFrom(await original<typeof import('../../platform/src/api')>()),
)
vi.mock('../../gates/src/api', () => ({ passOn: () => true }))
vi.mock('../../sync-client/src/api', () => ({ hub: fake.hub }))
vi.mock('./exchange', () => ({ syncOnce: fake.syncOnce }))
vi.mock('./store.svelte', () => ({ pass: fake.pass }))
afterEach(() => {
  vi.useRealTimers()
})
test('a sync the network refused is tried again soon, not at the next five-minute round, and no round runs while the phone has the app in the background', async () => {
  vi.useFakeTimers()
  fake.syncOnce.mockRejectedValue(new TypeError('Failed to fetch'))
  const { passSync, startPassSync } = await import('./syncing.svelte')
  startPassSync()
  await elapse(0)
  expect(passSync.state).toBe('offline')
  const tried = fake.syncOnce.mock.calls.length
  fake.syncOnce.mockResolvedValue('synced')
  await elapse(30_000)
  expect(fake.syncOnce.mock.calls.length).toBeGreaterThan(tried)
  expect(passSync.state).toBe('synced')
  const settled = fake.syncOnce.mock.calls.length
  window.dispatchEvent(new Event('online'))
  await elapse(0)
  expect(fake.syncOnce.mock.calls.length).toBe(settled + 1)
  goesAway()
  await elapse(60 * 60_000)
  expect(fake.syncOnce.mock.calls.length).toBe(settled + 1)
  comesBack()
  await elapse(0)
  expect(fake.syncOnce.mock.calls.length).toBe(settled + 2)
  fake.syncOnce.mockRejectedValue(new TypeError('Failed to fetch'))
  window.dispatchEvent(new Event('online'))
  goesAway()
  await elapse(60_000)
  expect(passSync.state).toBe('offline')
  fake.syncOnce.mockResolvedValue('synced')
  await elapse(60_000)
  expect(passSync.state).toBe('synced')
  comesBack()
})
test('a window that starts signed out leaves the passwords open in the others', async () => {
  vi.resetModules()
  fake.pass.lock.mockClear()
  fake.account.user = null as never
  const [{ flushSync }, { startPassSync }] = await Promise.all([import('svelte'), import('./syncing.svelte')])
  startPassSync()
  flushSync()
  expect(fake.pass.lock).not.toHaveBeenCalled()
})
