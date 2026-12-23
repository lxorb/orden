import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { signedInOffline } from '../../../../test/signed-in-offline'

const [ROOT, SPACE] = ['/spaces/Team', 's-team']
async function started() {
  vi.resetModules()
  const { workspace } = await import('../../workspace/src/api')
  workspace.changeSpaces(() => [{ id: 'team', name: 'Team', root: ROOT }])
  const { sync } = await import('../../sync-store/src/api')
  const { chatsHere } = await import('./space-chats.svelte')
  await import('../../sync-ports')
  const { startup } = await import('../../launch/src/api')
  await startup.shown()
  return { sync, chatsHere }
}
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')))
})
afterEach(() => vi.unstubAllGlobals())
async function syncedBefore(syncVersion: number) {
  const mirror = { spaceId: SPACE, cursor: 0, notes: {}, files: {} }
  if (syncVersion === 1) {
    localStorage.setItem('orden:mirrors', JSON.stringify({ account: 'ana', seen: true, mirrors: { [ROOT]: mirror } }))
  }
  const { sync } = await started()
  const { account } = await import('../../accounts/src/api')
  account.token = 'the session'
  account.user = { id: 'ana', email: 'ana@example.com', name: null, syncVersion }
  sync.start()
  if (syncVersion === 2) {
    const core = await vi.waitUntil(() => sync.engine?.engine?.core, 5_000)
    core.addSpace(SPACE, ROOT, 'owner')
  }
  await vi.waitFor(() => expect(sync.spaceIdKept(ROOT)).toBe(SPACE))
  sync.stop()
  await settle()
}
test.each([1, 2])(
  'started offline, a space synced by engine %i shows its chats to who is signed in here, and to nobody after a sign-out or in the session of another (lxorb/orden-issues#2679)',
  async (syncVersion) => {
    await syncedBefore(syncVersion)
    localStorage.setItem('orden:chat-spaces', JSON.stringify([SPACE]))
    const { sync, chatsHere } = await started()
    const account = await signedInOffline('ana')
    await vi.waitFor(() => expect(account.unreached).toBe(true))
    expect([account.user, sync.engineReady, chatsHere(ROOT), chatsHere('/spaces/Other')]).toEqual([
      null,
      false,
      true,
      false,
    ])
    await account.signOut()
    expect(chatsHere(ROOT)).toBe(false)
    localStorage.setItem('orden:chat-spaces', JSON.stringify([SPACE]))
    const again = await started()
    const other = await signedInOffline('ben')
    await vi.waitFor(() => expect(other.unreached).toBe(true))
    expect([other.accountId, again.chatsHere(ROOT)]).toEqual(['ben', false])
  },
)
