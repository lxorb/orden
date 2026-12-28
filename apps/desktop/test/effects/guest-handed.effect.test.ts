import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fakeLocks } from '../fake-locks'
import { elapse, settle } from './settle'

Object.defineProperty(navigator, 'locks', { configurable: true, value: fakeLocks() })
const site = { up: true, me: 'u1', spaces: ['s'] }
vi.stubGlobal('fetch', (url: string) => {
  if (!site.up) return Promise.reject(new TypeError('Failed to fetch'))
  const { pathname } = new URL(url, 'http://x.test')
  const said = {
    '/v1/me': { user: { id: site.me, email: 'a@example.com', name: null, nicks: {} } },
    '/v1/spaces': { spaces: site.spaces.map((id) => ({ id, name: id, role: 'owner' })), deleted: [] },
  }[pathname]
  return Promise.resolve(new Response(JSON.stringify(said ?? {})))
})
let arrives = (): void => undefined
let part: Promise<void>
providePort('shell.part', async (load) => {
  await part
  return load()
})
const { account } = await import('../../src/lib/accounts/src/api')
const { sync } = await import('../../src/lib/sync-store/src/api')
const { leadSync, openSyncStore, put, runner } = await import('../../src/lib/sync-client/src/api')
const handing = vi.spyOn(runner, 'handOver')
const owed = () => localStorage.getItem('orden:guest-was')
const handed = () => localStorage.getItem('orden:left-record')
async function signIn(id: string, was?: string) {
  site.me = id
  const user = { id, email: 'a@example.com', name: null, nicks: {} }
  await account.arrive(account.question(), `session-${id}`, { user }, { was })
  sync.start()
}
async function signOut() {
  sync.stop()
  await account.signOut()
}
async function tried(times: number) {
  await vi.waitFor(() => expect(handing).toHaveBeenCalledTimes(times))
  await Promise.allSettled(handing.mock.results.map((one) => one.value as unknown))
  await settle()
}
beforeEach(async () => {
  localStorage.clear()
  handing.mockClear()
  part = new Promise((go) => (arrives = go))
  const store = await openSyncStore('guest:g')
  await store.write([
    put('spaces', { space_id: 's', root: '/Here', cursor: 1, role: 'owner', store: null }),
    put('meta', { key: 'first:s', value: 1 }),
  ])
  await store.close()
})
afterEach(async () => {
  vi.useRealTimers()
  Object.assign(site, { up: true, spaces: ['s'] })
  await signOut()
})
test('what a guest left unsent is owed until the network has brought all that handing it over takes', async () => {
  site.spaces = []
  await account.arrive(account.question(), 'session-g', { guest: { id: 'g', name: 'Guest' } })
  site.up = false
  await signIn('u1', 'guest:g')
  arrives()
  await tried(1)
  expect([owed(), handed()]).toEqual(['g', null])
  Object.assign(site, { up: true, spaces: ['s'] })
  sync.start()
  await tried(2)
  expect(owed()).toBeNull()
  expect(JSON.parse(handed() ?? '')).toMatchObject({ account: 'u1', mirrors: { '/Here': { spaceId: 's' } } })
})
test('it is owed to the account the guest became, whoever signs in after it', async () => {
  arrives()
  const lead = await leadSync(undefined, 'guest:g')
  await signIn('u1', 'guest:g')
  await vi.waitFor(() => expect(handing).toHaveBeenCalled())
  await settle()
  await signOut()
  await signIn('u2')
  lead?.release()
  await tried(2)
  expect([owed(), handed()]).toEqual(['g', null])
  await signOut()
  await signIn('u1')
  await tried(3)
  expect(owed()).toBeNull()
  expect(JSON.parse(handed() ?? '')).toMatchObject({ account: 'u1', mirrors: { '/Here': { spaceId: 's' } } })
})
test('each of two guests is owed to its own account until it is handed over', async () => {
  site.up = false
  arrives()
  await signIn('u1', 'guest:g')
  await tried(1)
  await signOut()
  await signIn('u2', 'guest:h')
  await tried(3)
  expect(owed()).toBe('g h')
  await signOut()
  site.up = true
  await signIn('u1')
  await tried(5)
  expect(owed()).toBe('h')
  expect(JSON.parse(handed() ?? '')).toMatchObject({ account: 'u1', mirrors: { '/Here': { spaceId: 's' } } })
})
test('it is owed no longer once that account is deleted', async () => {
  site.up = false
  arrives()
  await signIn('u1', 'guest:g')
  await tried(1)
  sync.stop()
  await account.signOut('deleted')
  site.up = true
  await signIn('u2')
  await tried(2)
  expect([owed(), handed()]).toEqual([null, null])
})
test('it is still owed when another window holds for too long what the guest had', async () => {
  const lead = await leadSync(undefined, 'guest:g')
  vi.useFakeTimers()
  arrives()
  await signIn('u1', 'guest:g')
  await elapse(11_000)
  vi.useRealTimers()
  await tried(1)
  expect(owed()).toBe('g')
  lead?.release()
  sync.start()
  await tried(2)
  expect(owed()).toBeNull()
})
