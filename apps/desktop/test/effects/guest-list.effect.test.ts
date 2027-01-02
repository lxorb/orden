import { providePort, workspaceView } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'
import { serveSyncStore } from '../sync-store'

const site = { up: true }
vi.stubGlobal('fetch', (url: string) => {
  if (!site.up) return Promise.reject(new TypeError('Failed to fetch'))
  const spaces = new URL(url, 'http://x.test').pathname === '/v1/spaces'
  return Promise.resolve(new Response(JSON.stringify(spaces ? { spaces: [], deleted: [] } : {})))
})
providePort('workspace.view', {
  ...workspaceView(),
  spaces: [{ id: 'a', name: 'Plans', root: '/Plans' }],
  spacesKnown: () => Promise.resolve(),
})
serveSyncStore({ remoteIdFor: () => 's', roleKept: () => 'write' })
const { account } = await import('../../src/lib/accounts/src/api')
const { roleOf } = await import('../../src/lib/sharing/src/api')
const { settleLocalNotes } = await (await import('../../src/lib/sync-left/src/api')).settling()
const { prompt } = await import('../../src/lib/ui-kit/src/api')
beforeEach(async () => {
  localStorage.clear()
  site.up = true
  await account.signOut()
  await account.arrive(account.question(), 'session-g', { guest: { id: 'g', name: 'Guest' } })
  await vi.waitFor(() => expect([account.listed, roleOf('/Plans')]).toEqual([true, null]))
  site.up = false
  const user = { id: 'u', email: 'a@example.com', name: null, nicks: {} }
  await account.arrive(account.question(), 'session-u', { user }, { was: 'guest:g' })
})
test('what a guest could reach says nothing about the role of the account the guest became', () => {
  expect([account.listed, roleOf('/Plans')]).toEqual([false, 'write'])
})
test('nor that the notes here meet none of that account', async () => {
  const asked = vi.spyOn(prompt, 'choose').mockResolvedValue('merge')
  await settleLocalNotes()
  expect(asked).toHaveBeenCalledOnce()
})
