import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { AccountDouble } from '../../accounts/test/fakes'
import type { SyncWorld } from './sync-world'

vi.mock('../../accounts/src/account.svelte', async () => ({
  account: (await import('../../accounts/test/fakes')).accountDouble(),
}))
const server = vi.hoisted(() => ({
  held: null as Promise<void> | null,
  invites: [] as unknown[],
  outcome: 'synced',
  begun: 0,
  lock: vi.fn(),
  backfill: vi.fn(() => Promise.resolve({ changed: false, whole: true })),
  renew: vi.fn(() => Promise.resolve(false)),
}))
vi.mock('../../platform/src/log', () => ({ log: () => undefined }))
vi.mock('../../gates/src/api', () => ({ passOn: () => true }))
vi.mock('../../sync-client/src/hub.svelte', () => ({ hub: { device: 'device' } }))
vi.mock('./device-rows', () => ({ deviceRows: {} }))
vi.mock('./sync', () => ({ PassApi: vi.fn() }))
vi.mock('./synced', () => ({ invitesOf: () => Promise.resolve([]) }))
vi.mock('./store.svelte', () => ({
  pass: {
    state: 'open',
    conflict: false,
    start: () => Promise.resolve(),
    accountHeard: () => undefined,
    lock: server.lock,
    backfillTrust: server.backfill,
    renewKeys: server.renew,
  },
}))
vi.mock('./exchange', () => ({
  syncOnce: async (world: SyncWorld) => {
    server.begun++
    await server.held
    world.invited(server.invites as never)
    return server.outcome
  },
}))
const { passSync } = await import('./syncing.svelte')
const { pass } = await import('./store.svelte')
const account = (await import('../../accounts/src/account.svelte')).account as unknown as AccountDouble
function hold(): () => void {
  let free: () => void = () => undefined
  server.held = new Promise((resolve) => (free = resolve))
  return free
}
beforeEach(() => {
  server.held = null
  server.outcome = 'synced'
  server.invites = [{ vault: 'v1' }]
  account.signInAs('a')
  passSync.signedOut()
})
describe('the passwords synced for an account', () => {
  test('say when they last synced and who invited them', async () => {
    await passSync.refresh()
    expect(passSync.state).toBe('synced')
    expect(passSync.at).not.toBeNull()
    expect(passSync.invites).toEqual([{ vault: 'v1' }])
  })
  test('are synced once more for whoever asked while a sync was under way', async () => {
    server.begun = 0
    const free = hold()
    const first = passSync.refresh()
    const asked = [passSync.refresh(), passSync.refresh()]
    free()
    await first
    expect(server.begun).toBe(1)
    await Promise.all(asked)
    expect(server.begun).toBe(2)
  })
  test('sign their vaults’ keys again until the account took every one', async () => {
    server.backfill.mockClear()
    server.backfill.mockResolvedValueOnce({ changed: false, whole: false })
    for (let round = 0; round < 3; round++) await passSync.refresh()
    expect(server.backfill).toHaveBeenCalledTimes(2)
  })
  test('look for a vault that needs a new key after every sync, and sync once more when one was made', async () => {
    for (let round = 0; round < 3; round++) await passSync.refresh()
    server.renew.mockClear()
    server.renew.mockResolvedValueOnce(true)
    server.begun = 0
    await passSync.refresh()
    await vi.waitFor(() => expect(server.renew).toHaveBeenCalledTimes(2))
    expect(server.begun).toBe(2)
  })
  test('keep nothing of when or who once the account signs out', async () => {
    await passSync.refresh()
    account.signOut()
    passSync.signedOut()
    expect(passSync.at).toBeNull()
    expect(passSync.invites).toEqual([])
  })
  test('never show the next account what the last one’s sync came back with', async () => {
    const free = hold()
    server.outcome = 'conflict'
    const syncing = passSync.refresh()
    account.signInAs('b')
    passSync.signedOut()
    free()
    await syncing
    expect(passSync.invites).toEqual([])
    expect(passSync.at).toBeNull()
    expect(passSync.state).toBe('off')
    expect(pass.conflict).toBe(false)
  })
  test('lock the passwords when the account signs out or another one signs in', () => {
    server.lock.mockClear()
    account.signInAs('b')
    expect(server.lock).toHaveBeenCalledTimes(1)
    account.signOut()
    expect(server.lock).toHaveBeenCalledTimes(2)
  })
})
