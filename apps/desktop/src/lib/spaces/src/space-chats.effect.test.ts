import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { signedInOffline } from '../../../../test/signed-in-offline'

const [ROOT, SPACE] = ['/spaces/Team', 's-team']
async function started() {
  vi.resetModules()
  const { workspace } = await import('../../workspace/src/api')
  workspace.changeSpaces(() => [{ id: 'team', name: 'Team', root: ROOT }])
  const { sync } = await import('../../sync-store/src/api')
  const { chatsShownIn } = await import('../../gates/src/api')
  await import('../../sync-ports')
  return { sync, chatsShownIn }
}
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')))
})
afterEach(() => vi.unstubAllGlobals())
test('started offline, a space paired before shows its chats to who is signed in here, and to nobody after a sign-out or in the session of another (lxorb/orden-issues#2679)', async () => {
  const { keepHomes } = await import('../../left-spaces/src/api')
  keepHomes('ana', [{ root: ROOT, spaceId: SPACE }])
  localStorage.setItem('orden:chat-spaces', JSON.stringify([SPACE]))
  const { sync, chatsShownIn } = await started()
  const account = await signedInOffline('ana')
  await vi.waitFor(() => expect(account.unreached).toBe(true))
  expect([account.user, sync.engineReady, chatsShownIn(ROOT), chatsShownIn('/spaces/Other')]).toEqual([
    null,
    false,
    true,
    false,
  ])
  await account.signOut()
  expect(chatsShownIn(ROOT)).toBe(false)
  localStorage.setItem('orden:chat-spaces', JSON.stringify([SPACE]))
  const again = await started()
  const other = await signedInOffline('ben')
  await vi.waitFor(() => expect(other.unreached).toBe(true))
  expect([other.accountId, again.chatsShownIn(ROOT)]).toEqual(['ben', false])
})
