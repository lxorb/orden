import 'fake-indexeddb/auto'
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
const { account } = await import('../../src/lib/accounts/src/api')
const { sync } = await import('../../src/lib/sync-store/src/api')
const { leadSync, openSyncStore, put, runner } = await import('../../src/lib/sync-client/src/api')
const handing = vi.spyOn(runner, 'handOver')
const left = (): unknown => JSON.parse(localStorage.getItem('orden:left-record') ?? 'null')
const HANDED = {
  account: 'u1',
  isStoreStale: true,
  mirrors: { '/Here': expect.objectContaining({ spaceId: 's' }) as unknown },
}
const owed = { account: 'u1', isStoreStale: true, mirrors: {}, from: 'guest:g' }
async function guestIn(id = 'g') {
  await account.arrive(account.question(), `session-${id}`, { guest: { id, name: 'Guest' } })
}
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
  await guestIn()
  site.up = false
  await signIn('u1', 'guest:g')
  await tried(1)
  expect(left()).toEqual(owed)
  Object.assign(site, { up: true, spaces: ['s'] })
  sync.start()
  await tried(2)
  expect(left()).toEqual(HANDED)
  sync.start()
  await settle()
  expect(handing).toHaveBeenCalledTimes(2)
})
test('it is still owed to the account the guest became when that one signs out and in again', async () => {
  await guestIn()
  site.up = false
  await signIn('u1', 'guest:g')
  await tried(1)
  await signOut()
  site.up = true
  await signIn('u1')
  await tried(2)
  expect(left()).toEqual(HANDED)
})
test('it is never handed over once another account or guest was here', async () => {
  for (const other of [() => signIn('u2'), () => guestIn('h')]) {
    await guestIn()
    site.up = false
    await signIn('u1', 'guest:g')
    await signOut()
    site.up = true
    await other()
    await signOut()
    await signIn('u1')
    await settle()
    expect(left()).toEqual({ account: 'u1', isStoreStale: true, mirrors: {} })
    await signOut()
  }
})
test('a handover that ends once another account is here leaves nothing', async () => {
  const lead = await leadSync(undefined, 'guest:g')
  await guestIn()
  await signIn('u1', 'guest:g')
  await vi.waitFor(() => expect(handing).toHaveBeenCalled())
  await settle()
  await signOut()
  await signIn('u2')
  lead?.release()
  await tried(1)
  expect(left()).toEqual({ account: 'u2', isStoreStale: true, mirrors: {} })
})
test('it is still owed when another window holds for too long what the guest had', async () => {
  const lead = await leadSync(undefined, 'guest:g')
  await guestIn()
  vi.useFakeTimers()
  await signIn('u1', 'guest:g')
  await elapse(11_000)
  vi.useRealTimers()
  await tried(1)
  expect(left()).toEqual(owed)
  lead?.release()
  sync.start()
  await tried(2)
  expect(left()).toEqual(HANDED)
})
