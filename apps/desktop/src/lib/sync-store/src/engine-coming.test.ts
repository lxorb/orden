import { providePort, type SyncWorkspacePort } from '@orden/contracts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { memoryStorage } from '../../../../test/storage'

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
  placedApart: () => Promise.resolve(null),
})
const { account } = await import('../../accounts/src/api')
const { sync } = await import('./sync.svelte')
const listening = { addEventListener: () => undefined, removeEventListener: () => undefined }
vi.stubGlobal('document', { ...listening, hidden: false })
vi.stubGlobal('window', listening)
const signIn = (token: string) => {
  account.token = token
  account.user = { id: token, email: `${token}@example.com`, name: token }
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
test('a pass asked for before the account has said who is signed in moves nothing (lxorb/orden-issues#2651)', async () => {
  account.token = 'session'
  account.user = null
  sync.start()
  expect(await sync.pass()).toBe(false)
  sync.nudge('everywhere')
  await elapse(10_000)
  expect([sync.engineReady, sync.status, paired, asked]).toEqual([false, 'off', [], []])
})
test('a pass asked for while the engine is still loading waits for it', async () => {
  signIn('session')
  sync.start()
  expect(await sync.pass()).toBe(false)
  expect([paired, asked]).toEqual([[], []])
})
