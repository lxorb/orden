import { providePort, type SyncWorkspacePort } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
const asked: string[] = []
vi.stubGlobal('fetch', (url: string) => {
  asked.push(url.slice(url.indexOf('/v')))
  return Promise.resolve(new Response(JSON.stringify({ spaces: [] }), { status: 200 }))
})
const paired: string[] = []
providePort('sync.workspace', {
  spaces: [{ id: 'n', root: '/spaces/Notes', name: 'Notes' }],
} as unknown as SyncWorkspacePort)
providePort('sync.pairing', {
  pairSpaces: (signIn) => {
    paired.push(signIn.lend((token) => token))
    return Promise.resolve()
  },
})
const { account } = await import('../../accounts/src/api')
const { sync } = await import('./sync.svelte')
const listening = { addEventListener: () => undefined, removeEventListener: () => undefined }
vi.stubGlobal('document', { ...listening, hidden: false })
vi.stubGlobal('window', listening)
const signIn = (token: string, syncVersion?: 1 | 2) => {
  account.token = token
  account.user = { id: token, email: `${token}@example.com`, name: token, syncVersion }
}
beforeEach(() => {
  held.clear()
  asked.length = 0
  paired.length = 0
  vi.useFakeTimers()
})
afterEach(() => {
  sync.stop()
  vi.useRealTimers()
})
describe('a pass asked for before the account has said who is signed in', () => {
  test('moves nothing, and the engine the account asks for then passes once (lxorb/orden-issues#2651)', async () => {
    account.token = 'session'
    account.user = null
    sync.start()
    expect(await sync.pass()).toBe(false)
    sync.nudge()
    await vi.advanceTimersByTimeAsync(10_000)
    expect([paired, asked, held.has('orden:mirrors')]).toEqual([[], [], false])
    signIn('session', 1)
    sync.start()
    await vi.waitFor(() => expect(paired).toEqual(['session']))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(paired).toEqual(['session'])
  })
})
test.each([null, '2'])('an account that has not named its engine starts none, with %s stored here', async (stored) => {
  if (stored) held.set('orden:sync-version', stored)
  signIn('session')
  sync.start()
  expect(await sync.pass()).toBe(false)
  await vi.advanceTimersByTimeAsync(10_000)
  expect([sync.engineReady, paired, held.get('orden:sync-version') ?? null]).toEqual([false, [], stored])
})
test('a pass still asking for the list of spaces when its engine is laid down moves nothing', async () => {
  const root = '/spaces/Notes'
  const mirror = { spaceId: 's1', root, cursor: 0, notes: {}, offered: {}, files: {}, dropped: false, shared: false }
  held.set('orden:mirrors', JSON.stringify({ account: 'session', seen: true, mirrors: { [root]: mirror } }))
  signIn('session', 1)
  sync.start()
  let answer = () => undefined as unknown
  const load = vi.spyOn(account, 'loadSpaces').mockReturnValue(new Promise((done) => (answer = () => done(undefined))))
  const run = sync.pass()
  await vi.waitFor(() => expect(load).toHaveBeenCalled())
  sync.stop()
  answer()
  expect(await run).toBe(false)
  expect([paired, asked]).toEqual([[], []])
  load.mockRestore()
})
describe('a pass asked for while the second sync engine is still loading', () => {
  test('waits for that engine instead of pairing and syncing as the first one', async () => {
    signIn('session', 2)
    sync.start()
    expect(await sync.pass()).toBe(false)
    expect(paired).toEqual([])
    expect(asked).toEqual([])
    expect(held.has('orden:mirrors')).toBe(false)
  })
  test('runs as the first engine again once an account on it signs in after one on the second', async () => {
    signIn('session', 2)
    sync.start()
    sync.stop()
    signIn('other', 1)
    sync.start()
    await vi.waitFor(() => expect(paired).toEqual(['other']))
    expect(sync.engine).toBeNull()
  })
})
