import { providePort, type SyncFileOp, syncStore, type SyncWorkspacePort, workspaceView } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
const asked: string[] = []
vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  asked.push(`${init?.method ?? 'GET'} ${url.slice(url.indexOf('/v'))}`)
  return Promise.resolve(new Response(JSON.stringify({ spaces: [] }), { status: 200 }))
})
const joined = vi.hoisted(() => ({ free: () => undefined }))
const leaving = vi.hoisted((): { done: () => void } => ({ done: () => undefined }))
const told = vi.hoisted((): unknown[] => [])
const FILES = vi.hoisted((): Record<string, string> => ({ parent: '/spaces/Uni/Analysis II/Analysis II.md' }))
vi.mock('../../launch/src/api', () => ({
  startup: { turn: () => Promise.resolve() },
}))
vi.mock('../../sync-client/src/api', () => ({
  runner: {
    status: 'idle',
    lastError: null,
    lastSyncedAt: null,
    passing: false,
    start: () => Promise.resolve(),
    stop: () => new Promise<void>((done) => (leaving.done = done)),
    joinedOf: () => joined,
    passNow: () => Promise.resolve(true),
    remoteIdFor: () => 'uni',
    roleKept: () => 'owner',
    tracked: () => null,
    fileOf: (id: string) => FILES[id] ?? null,
    follow: (op: unknown) => Promise.resolve(void told.push(op)),
    follows: (op: object) => void told.push({ ...op, only: 'heard' }),
    wrote: (path: string) => Promise.resolve(void told.push(path)),
    forget: (root: string) => Promise.resolve(void told.push(root)),
  },
}))
providePort('sync.workspace', {
  spaces: [{ id: 'uni', root: '/spaces/Uni', name: 'Uni' }],
} as unknown as SyncWorkspacePort)
providePort('sync.pairing', { pairSpaces: () => Promise.resolve(), placedApart: () => Promise.resolve(null) })
const { account } = await import('../../accounts/src/api')
const { sync } = await import('./sync.svelte')
await import('../../sync-client/src/api')
const listening = { addEventListener: () => undefined, removeEventListener: () => undefined }
vi.stubGlobal('document', { ...listening, hidden: false })
vi.stubGlobal('window', listening)

describe('a file made and written while the sync engine is still loading', () => {
  const made = { op: 'created', path: '/spaces/Uni/Early.md', kind: 'file', root: '/spaces/Uni' } as const
  test('is told to that engine, in the order it happened', async () => {
    account.token = 'session'
    account.user = null
    void sync.follow(made)
    sync.wrote(made.path)
    account.user = { id: 'u1', email: 'one@example.com', name: 'One' }
    await vi.waitFor(() => expect(told).toEqual([made, made.path]))
  })
  test('is not told to the engine of the account that signs in after the one it was made under', async () => {
    told.length = 0
    account.token = 'session'
    void sync.follow(made)
    account.token = 'another'
    sync.wrote('/spaces/Uni/Theirs.md')
    await vi.waitFor(() => expect(told).toEqual(['/spaces/Uni/Theirs.md']))
  })
})
test('what another window did is heard, and what this one did is followed', async () => {
  account.token = 'session'
  account.user = { id: 'u1', email: 'one@example.com', name: 'One' }
  sync.start()
  await vi.waitFor(() => expect(sync.engineReady).toBe(true))
  const followers: ((op: SyncFileOp) => unknown)[] = []
  const stop = providePort('workspace.view', {
    ...workspaceView(),
    follow: (one) => {
      followers.push(one)
      return () => undefined
    },
  })
  told.length = 0
  const file = { op: 'removed', path: '/spaces/Uni/Plan.md', kind: 'file', root: '/spaces/Uni' } as const
  const heard = { ...file, heard: true } as const
  for (const follower of followers) for (const op of [file, heard]) await follower(op)
  expect(told).toEqual([file, { ...heard, only: 'heard' }])
  stop()
  sync.stop()
  leaving.done()
})
test.each([
  ['its owner', 'owner', 'session', ['DELETE /v1/spaces/uni']],
  ['a member', 'write', 'session', ['DELETE /v1/spaces/uni/share/me']],
  ['somebody whose role is not known yet', null, 'session', []],
  ['the next session, which began meanwhile', 'owner', 'another-session', []],
] as const)('a space let go of here ends on the account as %s ends it', async (_who, role, then, calls) => {
  account.token = 'session'
  account.user = { id: 'u1', email: 'one@example.com', name: 'One' }
  sync.start()
  await vi.waitFor(() => expect(sync.engineReady).toBe(true))
  const end = await sync.ending('/spaces/Uni', role)
  told.length = 0
  asked.length = 0
  end.owe()
  account.token = then
  await end.tell()
  expect(told).toEqual(['/spaces/Uni'])
  await vi.waitFor(() => expect(asked).toEqual(calls))
  held.clear()
  sync.stop()
  leaving.done()
})
describe('a note id', () => {
  test('leads back to the note path once the engine is up', async () => {
    account.token = 'session'
    account.user = { id: 'u1', email: 'one@example.com', name: 'One' }
    sync.start()
    await vi.waitFor(() => expect(syncStore()?.engineReady).toBe(true))
    expect(syncStore()?.pathOf('parent')).toBe('/spaces/Uni/Analysis II/Analysis II.md')
    expect(syncStore()?.pathOf('gone')).toBeNull()
    sync.stop()
    expect(syncStore()?.engineReady).toBe(false)
    leaving.done()
  })
  test('a save is still told what its note is joined to while the engine is leaving', async () => {
    sync.start()
    await vi.waitFor(() => expect(sync.engineReady).toBe(true))
    const note = {} as Parameters<typeof sync.joinedOf>[0]
    expect(sync.joinedOf(note)).toBe(joined)
    sync.stop()
    expect(sync.joinedOf(note)).toBe(joined)
    leaving.done()
  })
})
