import { providePort, type SyncPairing, type SyncWorkspacePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => held.get(key) ?? null,
  setItem: (key: string, value: string) => void held.set(key, value),
  removeItem: (key: string) => void held.delete(key),
  key: () => null,
  length: 0,
  clear: () => held.clear(),
})
const paired: string[][] = []
providePort('sync.workspace', { spaces: [] } as unknown as SyncWorkspacePort)
providePort('sync.pairing', {
  pairSpaces: (_token: string, pairing: SyncPairing) => {
    const known = new Set(pairing.pairs().map((one) => one.spaceId))
    const fresh = account.spaces.map((one) => one.id).filter((id) => !known.has(id))
    for (const id of fresh) pairing.pair(`/spaces/${id}`, id, true)
    paired.push(fresh)
    return Promise.resolve()
  },
})
const { account } = await import('../../accounts/src/api')
const { sync } = await import('./sync.svelte')
test('a space the account was let into is paired at the next pass, not a minute later (lxorb/orden-issues#1973)', async () => {
  account.token = 'session'
  account.loadSpaces = () => Promise.resolve()
  sync.run = () => Promise.resolve(false)
  await sync.pass()
  expect(paired).toEqual([[]])
  await sync.pass()
  expect(paired).toEqual([[]])
  account.spaces = [{ id: 'let-in' }] as unknown as typeof account.spaces
  await sync.pass()
  expect(paired).toEqual([[], ['let-in']])
  await sync.pass()
  expect(paired).toEqual([[], ['let-in']])
})
