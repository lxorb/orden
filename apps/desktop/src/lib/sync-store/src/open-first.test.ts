import { providePort, type SyncWorkspacePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'

const pull = vi.fn((..._: unknown[]) => Promise.resolve(false))
vi.mock('../../sync-mirror/src/api', async (original) => ({
  ...(await original<typeof import('../../sync-mirror/src/api')>()),
  notePass: () => Promise.resolve({ pull, push: () => Promise.resolve(false) }),
}))
const mirror = { spaceId: 's1', root: '/spaces/Work', cursor: 0, notes: {}, offered: {}, files: {} }
const kept = { account: null, seen: true, mirrors: { '/spaces/Work': { ...mirror, dropped: false, shared: false } } }
vi.stubGlobal('localStorage', memoryStorage(new Map([['orden:mirrors', JSON.stringify(kept)]])))
providePort('sync.workspace', {
  spaces: [{ id: 'one', name: 'Work', root: '/spaces/Work' }],
  openNotes: [],
  openPaths: new Set(['/spaces/Work/waiting.md', '/spaces/Other/b.md']),
} as unknown as SyncWorkspacePort)
const { account } = await import('../../accounts/src/api')
const { sync } = await import('./api')
const listening = { addEventListener: () => undefined, removeEventListener: () => undefined }
vi.stubGlobal('document', { ...listening, hidden: false })
vi.stubGlobal('window', listening)
const load = vi.spyOn(account, 'loadSpaces').mockResolvedValue(undefined)
test('a pass fetches the file of a tab that waits for its words first', async () => {
  account.token = 'session'
  account.user = { id: 'u1', email: 'one@example.com', name: 'One', syncVersion: 1 }
  sync.start()
  await sync.first?.run()
  expect(pull).toHaveBeenCalledOnce()
  expect(pull.mock.calls[0]?.[3]).toMatchObject({ wanted: new Set(['waiting.md']) })
})
test('a pass still asking for the list of spaces when its engine is laid down pulls nothing', async () => {
  let answer = () => undefined as unknown
  load
    .mockClear()
    .mockReturnValue(new Promise(() => undefined))
    .mockReturnValueOnce(new Promise((done) => (answer = () => done(undefined))))
  sync.start()
  await vi.waitFor(() => expect(load).toHaveBeenCalled())
  pull.mockClear()
  sync.start()
  answer()
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2))
  expect(pull).not.toHaveBeenCalled()
})
