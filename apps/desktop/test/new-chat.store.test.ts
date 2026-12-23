import { registerTabKind } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const CHAT = `c_${'0'.repeat(32)}`
const held = vi.hoisted(() => ({ disk: null as unknown as import('./disk').Disk, readOnly: false }))
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => held.disk.invoke(command, args),
}))
const makes = vi.fn((_space: string) => Promise.resolve({ v: 1, chat: CHAT }))
vi.mock('../src/lib/chats-client/src/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/chats-client/src/http')>()),
  makeChat: makes,
}))
vi.mock('../src/lib/sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/sharing/src/sharing.svelte')>()),
  canWriteAt: () => !held.readOnly,
}))
vi.mock('../src/lib/chats-client/src/store.svelte', async () => {
  const { placesHere } = await import('../src/lib/chats-client/src/places-here.svelte')
  const make = async (folder: string, name: string) => (await placesHere.make(folder, name))?.path ?? null
  return { chats: { ready: true, make } }
})
const { Disk, memoryStorage } = await import('./disk')
const { files, folders } = (held.disk = new Disk())
vi.stubGlobal('localStorage', memoryStorage())
registerTabKind('chat', async () => (await import('../src/lib/chats-client/src/api')).chatTabKind)
const { workspace } = await import('../src/lib/workspace/src/api')
const { sync } = await import('../src/lib/sync-store/src/api')
const { account } = await import('../src/lib/accounts/src/account.svelte')
const { busy } = await import('../src/lib/ui-kit/src/busy.svelte')
await import('../src/lib/chats-client/src/view/host-here')
const { makeChat, nameNewChat, openChat } = await import('../src/lib/chats-client/src/view/open')
const { named } = await import('../src/lib/chats-client/src/view/categories.svelte')
const { chatsView } = await import('../src/lib/chats-client/src/view/chats-view.svelte')
const { chatSpaces } = await import('../src/lib/gates/src/api')
Object.defineProperty(account, 'me', { get: () => 'token' })
const remote = (id: string, chats: boolean) => ({ id, name: id, role: 'owner', shared: false, chats }) as never
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
const failed = vi.spyOn(busy, 'failed')
const idFor = vi.spyOn(sync, 'remoteIdFor')
vi.spyOn(sync, 'wrote').mockImplementation(() => undefined)
vi.spyOn(sync, 'pass').mockResolvedValue(true)
beforeEach(async () => {
  held.disk.reset()
  held.readOnly = false
  folders.add('/space/Work')
  files.set('/space/Work/Plan.md', '# Plan')
  files.set('/space/Taken.chat', '{"v":1,"chat":"c_other"}\n')
  vi.clearAllMocks()
  idFor.mockReturnValue('here')
  chatSpaces.everywhere = false
  Object.assign(account, { spaces: [remote('here', true)], listed: true })
  holdSpaces({ id: 's', name: 'Notes', root: '/space' })
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  chatsView.naming = null
  workspace.panel = 'tree'
  await workspace.loadTree()
})
const chats = () => [...files.keys()].filter((path) => path.endsWith('.chat') && path !== '/space/Taken.chat')
test.each([
  ['from the Chats panel, which stays (#2269)', 'chats', 'Team', '/space/Team.chat'],
  ['beside a chat of its name', 'tree', 'Taken', '/space/Taken 2.chat'],
  ['with nothing typed', 'tree', '  ', '/space/Chat.chat'],
] as const)('a new chat is named in the list first and then opens as a tab on its file, %s', async (...row) => {
  const [, panel, name, path] = row
  workspace.panel = panel
  const openView = vi.spyOn(workspace, 'openView')
  nameNewChat()
  expect([workspace.panel, chatsView.naming, makes.mock.calls]).toEqual([
    'chats',
    { what: 'new chat', folder: '/space', category: null },
    [],
  ])
  await named(chatsView.naming, name)
  expect(JSON.parse(files.get(path)!)).toEqual({ v: 1, chat: CHAT })
  expect([chats(), files.get('/space/Taken.chat')]).toEqual([[path], '{"v":1,"chat":"c_other"}\n'])
  expect(workspace.active).toMatchObject({ path, kind: 'channel', name: path.split('/').pop()!.replace('.chat', '') })
  expect(openView).toHaveBeenCalledTimes(1)
})
describe('no chat is made, and no tab', () => {
  const off = 'Chats are off. The owner or an admin of a space turns them on in its settings.'
  const offHere = 'Chats are off in this space. Its owner or an admin turns them on in Settings, Space.'
  test.each<[string, () => unknown, () => unknown, string | null]>([
    ['while no space has chats on', () => (account.spaces = [remote('here', false)]), () => nameNewChat(), off],
    [
      'opened while none has',
      () => (account.spaces = [remote('here', false)]),
      () => openChat('/space/Taken.chat'),
      off,
    ],
    [
      'in a space whose chats are off while another has them on',
      () => (account.spaces = [remote('here', false), remote('other', true)]),
      () => makeChat('/space', 'Team'),
      offHere,
    ],
    ['in a space shared to be read', () => (held.readOnly = true), () => nameNewChat(), null],
    [
      'left unnamed',
      () => undefined,
      async () => {
        nameNewChat()
        const asked = chatsView.naming
        chatsView.naming = null
        await named(asked, 'Late')
      },
      null,
    ],
  ])('%s', async (_what, given, act, says) => {
    given()
    await act()
    expect([chatsView.naming, makes.mock.calls, chats(), workspace.tabs]).toEqual([null, [], [], []])
    if (says) expect(failed).toHaveBeenCalledWith(says)
  })
  test.each([
    ['in a space the account does not hold', () => idFor.mockReturnValue(null), false],
    ['refused by the account, which is said', () => makes.mockRejectedValueOnce(new Error('403')), true],
  ])('%s', async (_what, given, said) => {
    given()
    nameNewChat()
    await named(chatsView.naming, 'Team')
    expect([chats(), workspace.tabs]).toEqual([[], []])
    if (said) expect(failed).toHaveBeenCalled()
  })
})
