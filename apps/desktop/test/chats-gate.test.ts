import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from './storage'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(store))
const { providePort, registered } = await import('@orden/contracts')
const {
  hiddenKinds,
  KINDS_KEY,
  EXPERIMENTAL_WORD,
  chatsMadeHere,
  chatsIn,
  chatsOn,
  chatSpaces,
  chatsShownHere,
  receive,
} = await import('../src/lib/gates/src/api')
const { runnable, SHORTCUTS } = await import('../src/lib/shortcuts/src/registry')
const { experimentalPane } = await import('../src/lib/settings/src/experimental-pane')
const { generalPane } = await import('../src/lib/settings/src/general-pane')
const { account } = await import('../src/lib/accounts/src/account.svelte')
await import('../src/lib/chats-client/src/api')
await registered()
const ROOTS: Record<string, string> = { '/spaces/Team': 's_team', '/spaces/Home': 's_home' }
const view = { activeRoot: '/spaces/Team' as string | null, tabs: [] as object[] }
providePort('workspace.view', {
  spaces: [
    { id: 'team', name: 'Team', root: '/spaces/Team' },
    { id: 'home', name: 'Home', root: '/spaces/Home' },
  ],
  get activeRoot() {
    return view.activeRoot
  },
  get tabs() {
    return view.tabs
  },
} as never)
providePort('sync.store', { spaceIdKept: (root: string) => ROOTS[root] ?? null } as never)
const space = (id: string, chats?: boolean) =>
  ({ id, name: id, role: 'owner', shared: false, ...(chats === undefined ? {} : { chats }) }) as never
beforeEach(() => {
  store.clear()
  hiddenKinds.restore()
  chatSpaces.everywhere = false
  view.activeRoot = '/spaces/Team'
  view.tabs = []
  account.spaces = [space('s_team', false), space('s_home')]
  Object.assign(account, { listed: true })
  Object.defineProperty(account, 'me', { get: () => 'token', configurable: true })
  Object.defineProperty(account, 'accountId', { get: () => 'ana', configurable: true })
})
const labels = (pane: { groups: { fields: unknown[] }[] }): string[] =>
  pane.groups.flatMap((group) => group.fields).map((one) => (one as { label?: string }).label ?? '')
const titles = () => generalPane().groups.map((group) => group.title)
const shown = () => SHORTCUTS.filter((one) => one.id === 'app.chats' && one.shown?.() !== false)
describe('Chats, a setting of each space', () => {
  test('is no longer an Experimental switch', () => {
    expect(labels(experimentalPane())).not.toContain('Chats')
    expect(experimentalPane().groups.flatMap((group) => group.fields)).not.toContainEqual(
      expect.objectContaining({ key: 'experimental.chats' }),
    )
  })
  test('is off while no space has chats on, even for a reader who turned the old Experimental switch on', () => {
    store.set(KINDS_KEY, JSON.stringify([EXPERIMENTAL_WORD, 'experimental-chats']))
    hiddenKinds.restore()
    receive({ hiddenKinds: [EXPERIMENTAL_WORD, 'experimental-chats'] })
    expect(chatsOn()).toBe(false)
    expect(runnable('app.chats')).toBe(false)
    expect(shown()).toEqual([])
    expect(chatsMadeHere()).toBe(false)
    expect(titles()).not.toContain('Chats')
  })
  test('a shared chat that is open turns chats on, but no space gets a panel or a new chat by it', () => {
    view.tabs = [{ kind: 'channel', path: null, note: { key: 'talk', shared: 'n_talk' } }]
    expect([chatsOn(), chatsShownHere(), chatsMadeHere(), runnable('app.chats')]).toEqual([true, false, false, false])
    view.tabs = [{ kind: 'channel', path: '/spaces/Team/Talk.chat', note: { key: 'talk', shared: null } }]
    expect(chatsOn()).toBe(false)
  })
  test('follows the flag of each space the account lists, not the device', () => {
    account.spaces = [space('s_team', true), space('s_home', false)]
    expect(chatsOn()).toBe(true)
    expect(runnable('app.chats')).toBe(true)
    expect(chatsIn('/spaces/Team')).toBe(true)
    expect(chatsIn('/spaces/Team/Plans/thesis.chat')).toBe(true)
    expect(chatsIn('/spaces/Home')).toBe(false)
    expect(chatsIn('/elsewhere')).toBe(false)
    expect(chatsMadeHere()).toBe(true)
    view.activeRoot = '/spaces/Home'
    expect([chatsMadeHere(), runnable('app.chats')]).toEqual([false, false])
    expect(titles()).toContain('Chats')
    expect(labels(generalPane())).toContain('Hours')
    account.spaces = [space('s_team', false), space('s_home', false)]
    expect(chatsOn()).toBe(false)
    expect(titles()).not.toContain('Chats')
  })
})
