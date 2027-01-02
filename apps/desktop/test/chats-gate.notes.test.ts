import { expect, test, vi } from 'vitest'
import { memoryStorage } from './storage'

vi.stubGlobal('localStorage', memoryStorage(new Map<string, string>()))
const { providePort, registered } = await import('@orden/contracts')
const { chatsOn, chatsShownHere } = await import('../src/lib/gates/src/api')
const { SHORTCUTS } = await import('../src/lib/shortcuts/src/registry')
const { account } = await import('../src/lib/accounts/src/account.svelte')
await registered()
providePort('workspace.view', {
  spaces: [{ id: 'team', name: 'Team', root: '/spaces/Team' }],
  activeRoot: '/spaces/Team',
  tabs: [],
} as never)
providePort('sync.store', { spaceIdKept: () => 's_team' } as never)

test('the notes app has no Chats panel, so its shortcut is not there', () => {
  account.spaces = [{ id: 's_team', name: 'Team', role: 'owner', shared: false, chats: true }] as never
  Object.assign(account, { listed: true })
  Object.defineProperty(account, 'me', { get: () => 'token', configurable: true })
  Object.defineProperty(account, 'accountId', { get: () => 'ana', configurable: true })
  const shown = SHORTCUTS.filter((one) => one.id === 'app.chats' && one.shown?.() !== false).length
  expect([__ORDEN_APP__, chatsOn(), chatsShownHere(), shown]).toEqual(['notes', false, false, 0])
})
