import { providePort, syncStore, type SyncWorkspacePort } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => held.get(key) ?? null,
  setItem: (key: string, value: string) => void held.set(key, value),
  removeItem: (key: string) => void held.delete(key),
  key: () => null,
  length: 0,
  clear: () => held.clear(),
})
vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ spaces: [] }), { status: 200 })))
const FILES = vi.hoisted((): Record<string, string> => ({ parent: '/spaces/Uni/Analysis II/Analysis II.md' }))
vi.mock('../../launch/src/api', async (original) => ({
  ...(await original<typeof import('../../launch/src/api')>()),
  startup: { turn: () => Promise.resolve() },
}))
vi.mock('../../sync-client/src/api', () => ({
  runner: {
    status: 'idle',
    lastError: null,
    lastSyncedAt: null,
    passing: false,
    start: () => Promise.resolve(),
    stop: () => Promise.resolve(),
    passNow: () => Promise.resolve(true),
    remoteIdFor: () => 'uni',
    roleKept: () => 'owner',
    tracked: () => null,
    fileOf: (id: string) => FILES[id] ?? null,
  },
}))
providePort('sync.workspace', {
  spaces: [{ id: 'uni', root: '/spaces/Uni', name: 'Uni' }],
} as unknown as SyncWorkspacePort)
providePort('sync.pairing', { pairSpaces: () => Promise.resolve() })
const { account } = await import('../../accounts/src/api')
const { sync } = await import('./sync.svelte')
const listening = { addEventListener: () => undefined, removeEventListener: () => undefined }
vi.stubGlobal('document', { ...listening, hidden: false })
vi.stubGlobal('window', listening)

describe('a note id on the second sync engine', () => {
  test('leads back to the note path, as on the first engine, once that engine is up', async () => {
    account.token = 'session'
    account.user = { id: 'u1', email: 'one@example.com', name: 'One', syncVersion: 2 }
    sync.start()
    await vi.waitFor(() => expect(syncStore()?.engineReady).toBe(true))
    expect(syncStore()?.pathOf('parent')).toBe('/spaces/Uni/Analysis II/Analysis II.md')
    expect(syncStore()?.pathOf('gone')).toBeNull()
    sync.stop()
    expect(syncStore()?.engineReady).toBe(false)
  })
})
