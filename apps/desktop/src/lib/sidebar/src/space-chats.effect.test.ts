import { type Component, flushSync, mount, unmount } from 'svelte'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import { providePort, registerSidebarPart } from '@orden/contracts'

const turned = vi.hoisted(() => [] as [string, boolean][])
vi.mock('../../accounts/src/client', async (actual) => {
  const real = await actual<typeof import('../../accounts/src/client')>()
  const setSpaceChats = (_token: string, id: string, on: boolean) => {
    turned.push([id, on])
    return Promise.resolve({ chats: on })
  }
  return {
    ...real,
    api: new Proxy(real.api, {
      get: (held, name, through) =>
        name === 'setSpaceChats' ? setSpaceChats : (Reflect.get(held, name, through) as unknown),
    }),
  }
})
vi.mock('../../collab/src/api', () => ({ rooms: { present: {}, following: null } }))
vi.mock('../../surfaces/src/api', () => ({
  askPanel: () => new Promise(() => undefined),
  chatsPanel: () => new Promise(() => undefined),
  linksPanel: () => new Promise(() => undefined),
  pagesNavigator: () => new Promise(() => undefined),
  searchPanel: () => new Promise(() => undefined),
  tasksPanel: () => new Promise(() => undefined),
  phoneTabsBar: () => new Promise(() => undefined),
  phoneYou: () => new Promise(() => undefined),
  showFeedback: () => undefined,
  spacesMenu: () => import('../../spaces/src/SpaceMenu.svelte'),
}))
const { workspace } = await import('../../workspace/src/api')
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
const { account } = await import('../../accounts/src/api')
const { chatSpaces } = await import('../../gates/src/api')
const { turnChats, turnsChats } = await import('../../spaces/src/space-chats.svelte')
const Sidebar = (await import('./Sidebar.svelte')).default
const SpaceSwitcher = (await import('./SpaceSwitcher.svelte')).default
await (await import('../../../../test/sidebar-parts')).registerSidebarParts()
HTMLElement.prototype.scrollIntoView = () => undefined
const unread: Record<string, number> = {}
const holding = new Set(['/held'])
const part = () =>
  registerSidebarPart({ id: 'chats', unreadIn: (root) => unread[root] ?? 0, holdsIn: (root) => holding.has(root) })
let drop = part()
function told(root: string, count: number) {
  unread[root] = count
  drop()
  drop = part()
}
afterAll(() => {
  drop()
  account.spaces = []
})
const IDS: Record<string, string> = { '/new': 's_new', '/held': 's_held' }
providePort('sync.store', { remoteIdFor: (root: string) => IDS[root] ?? null } as never)
const remote = (id: string, chats: boolean) =>
  ({ id, name: id, role: 'owner', shared: false, chats, notes: 0, bookmarks: [], icons: {} }) as never
vi.spyOn(account, 'loadSpaces').mockResolvedValue(undefined)
viewport.device = 'desktop'
chatSpaces.everywhere = false
account.token = 'session'
account.user = { id: 'u1', email: 'one@example.com', name: 'One', syncVersion: 2 }
account.spaces = [remote('s_new', false), remote('s_held', true)]
account.listed = true
workspace.tabs = []
workspace.changeSpaces(() => [
  { id: 'new', name: 'New', root: '/new' },
  { id: 'held', name: 'Held', root: '/held' },
])
beforeEach(() => {
  turned.length = 0
  told('/new', 0)
  told('/held', 0)
  account.spaces = [remote('s_new', false), remote('s_held', true)]
  workspace.panel = 'tree'
})
function drawn<Props extends Record<string, unknown>>(component: Component<Props>, props: Props) {
  const into = document.createElement('div')
  document.body.append(into)
  const shown = mount(component, { target: into, props })
  return {
    into,
    gone: () => {
      void unmount(shown)
      into.remove()
    },
  }
}
const tab = (into: HTMLElement) => into.querySelector('[data-tab="chats"]')
test('a space with chats off has no chats icon until its owner turns chats on for the space', async () => {
  workspace.activeSpaceId = 'new'
  workspace.panel = 'tree'
  const { into, gone } = drawn(Sidebar, { side: 'left' as const })
  const root = workspace.spaces[0]!.root
  await vi.waitFor(() => expect(turnsChats(root)).toBe(true))
  flushSync()
  expect(tab(into)).toBeNull()
  expect(into.querySelector('.panels')).toBeNull()
  void turnChats(root, true)
  await vi.waitFor(() => expect(tab(into)).not.toBeNull())
  expect(into.querySelector('.panels')).not.toBeNull()
  expect(into.querySelector('[data-tab="chats"] .unread')).toBeNull()
  told('/new', 2)
  await vi.waitFor(() => expect(into.querySelector('[data-tab="chats"] .unread')).not.toBeNull())
  void turnChats(root, false)
  await vi.waitFor(() => expect(tab(into)).toBeNull())
  expect(turned).toEqual([
    ['s_new', true],
    ['s_new', false],
  ])
  gone()
})
test('a member who does not manage the space may not turn its chats', () => {
  account.spaces = [{ ...(remote('s_new', false) as object), role: 'write' } as never, remote('s_held', true)]
  expect(turnsChats(workspace.spaces[0]!.root)).toBe(false)
  account.spaces = [remote('s_new', false), remote('s_held', true)]
})
test('a space whose chats are on shows chats, and a space with chats off shows no unread in the switcher', async () => {
  workspace.activeSpaceId = 'held'
  const { into, gone } = drawn(Sidebar, { side: 'left' as const })
  await vi.waitFor(() => expect(tab(into)).not.toBeNull())
  gone()
  told('/new', 3)
  told('/held', 0)
  const switcher = drawn(SpaceSwitcher, {})
  flushSync()
  expect(switcher.into.querySelector('.count')).toBeNull()
  told('/held', 1)
  workspace.activeSpaceId = 'new'
  await vi.waitFor(() => expect(switcher.into.querySelector('.count')?.textContent).toBe('1'))
  switcher.gone()
})
