import { providePort, type SyncPairing, type SyncWorkspacePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
const paired: string[][] = []
providePort('sync.workspace', { spaces: [] } as unknown as SyncWorkspacePort)
providePort('sync.pairing', {
  pairSpaces: (_by, pairing: SyncPairing) => {
    const known = new Set(pairing.pairs().map((one) => one.spaceId))
    const fresh = account.spaces.map((one) => one.id).filter((id) => !known.has(id))
    for (const id of fresh) pairing.pair(`/spaces/${id}`, id, true)
    paired.push(fresh)
    return Promise.resolve()
  },
})
const { account } = await import('../../accounts/src/api')
const { firstEngineFor } = await import('./first-engine.svelte')
test('a space the account was let into is paired at the next pass, not a minute later (lxorb/orden-issues#1973)', async () => {
  account.token = 'session'
  const user = { id: 'u1', email: 'one@example.com', name: 'One', syncVersion: 1 } as const
  account.user = user
  const engine = firstEngineFor(user)
  account.loadSpaces = () => Promise.resolve()
  engine.run = () => Promise.resolve(false)
  await engine.passNow()
  expect(paired).toEqual([[]])
  await engine.passNow()
  expect(paired).toEqual([[]])
  account.spaces = [{ id: 'let-in' }] as unknown as typeof account.spaces
  await engine.passNow()
  expect(paired).toEqual([[], ['let-in']])
  await engine.passNow()
  expect(paired).toEqual([[], ['let-in']])
})
