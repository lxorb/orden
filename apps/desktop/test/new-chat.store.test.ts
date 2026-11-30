import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from './disk'

const files = new Map<string, string>()
const folders = new Set<string>()
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const CHAT = `c_${'0'.repeat(32)}`
interface Entry {
  name: string
  path: string
  is_dir: boolean
  modified: number
  created: number
  children: Entry[]
}
function listing(root: string): Entry {
  const node = (path: string, dir: boolean): Entry => ({
    name: path.split('/').pop() ?? path,
    path,
    is_dir: dir,
    modified: 0,
    created: 0,
    children: [],
  })
  const tree = node(root, true)
  const at = new Map<string, Entry>([[root, tree]])
  for (const path of [...folders].sort()) {
    const made = node(path, true)
    at.set(path, made)
    at.get(path.slice(0, path.lastIndexOf('/')))?.children.push(made)
  }
  for (const path of [...files.keys()].sort()) {
    at.get(path.slice(0, path.lastIndexOf('/')))?.children.push(node(path, false))
  }
  return tree
}
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    const path = text(args?.path)
    switch (command) {
      case 'read_note': {
        const held = files.get(path)
        return held === undefined ? Promise.reject(new Error(`no ${path}`)) : Promise.resolve(held)
      }
      case 'write_note':
        files.set(path, text(args?.content))
        return Promise.resolve()
      case 'read_tree': {
        const root = text(args?.root)
        return root === '/space' || folders.has(root)
          ? Promise.resolve(listing(root))
          : Promise.reject(new Error(`no ${root}`))
      }
      case 'file_stamp':
        return Promise.resolve(files.has(path) ? { modified: 1, len: 1 } : null)
      default:
        return Promise.resolve()
    }
  },
}))
const asked = vi.hoisted(() => ({ spaces: [] as string[], refused: false }))
vi.mock('../src/lib/chats-client/src/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/chats-client/src/http')>()),
  makeChat: (space: string) => {
    asked.spaces.push(space)
    if (asked.refused) return Promise.reject(new Error('403'))
    return Promise.resolve({ v: 1, chat: `c_${'0'.repeat(32)}` })
  },
}))
const readOnly = vi.hoisted(() => new Set<string>())
vi.mock('../src/lib/sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/sharing/src/sharing.svelte')>()),
  canWriteAt: (path: string) => ![...readOnly].some((root) => path === root || path.startsWith(`${root}/`)),
}))
vi.mock('../src/lib/chats-client/src/store.svelte', async () => {
  const { makePointer } = await import('../src/lib/chats-client/src/pointers')
  return {
    chats: {
      ready: true,
      make: async (folder: string, name: string) => (await makePointer(folder, name))?.path ?? null,
    },
  }
})
vi.stubGlobal('localStorage', memoryStorage())
const { registerTabKind } = await import('@orden/contracts')
registerTabKind('chat', async () => (await import('../src/lib/chats-client/src/api')).chatTabKind)
const { workspace } = await import('../src/lib/workspace/src/api')
const { sync } = await import('../src/lib/sync-store/src/api')
const { account } = await import('../src/lib/accounts/src/account.svelte')
const { newKinds, offeredKinds } = await import('../src/lib/new-here/src/api')
const { busy } = await import('../src/lib/ui-kit/src/busy.svelte')
await import('../src/lib/chats-client/src/view/host-here')
const { makeChat, nameChat, openChat } = await import('../src/lib/chats-client/src/view/open')
const { chatsView } = await import('../src/lib/chats-client/src/view/chats-view.svelte')
const { chatSpaces } = await import('../src/lib/gates/src/api')
const remote = (chats: boolean) => [{ id: 'remote-space', name: 'Notes', role: 'owner', shared: false, chats } as never]
let opened: { path: string | null; name: string; pointer: boolean }[] = []
beforeEach(async () => {
  vi.restoreAllMocks()
  files.clear()
  folders.clear()
  folders.add('/space/Work')
  files.set('/space/Work/Plan.md', '# Plan')
  asked.spaces = []
  asked.refused = false
  readOnly.clear()
  opened = []
  chatSpaces.everywhere = false
  account.spaces = remote(true)
  account.listed = true
  Object.defineProperty(account, 'accountToken', { get: () => 'token', configurable: true })
  vi.spyOn(sync, 'remoteIdFor').mockReturnValue('remote-space')
  vi.spyOn(sync, 'wrote').mockImplementation(() => undefined)
  vi.spyOn(sync, 'pass').mockResolvedValue(true)
  const openView = workspace.openView.bind(workspace)
  vi.spyOn(workspace, 'openView').mockImplementation((...args) => {
    const path = args[2]
    opened.push({ path, name: args[1], pointer: path !== null && files.has(path) })
    return openView(...args)
  })
  workspace.spaces = [{ id: 's', name: 'Notes', root: '/space' }]
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  chatsView.naming = null
  workspace.panel = 'tree'
  await workspace.loadTree()
})
async function named(name: string) {
  await nameChat(name)
}
function pointerAt(path: string) {
  expect(JSON.parse(files.get(path) ?? '{}')).toEqual({ v: 1, chat: CHAT })
  expect(opened).toEqual([{ path, name: chatName(path), pointer: true }])
  expect(workspace.active?.path).toBe(path)
  expect(workspace.active?.kind).toBe('channel')
  expect(workspace.active?.name).toBe(chatName(path))
}
const chatName = (path: string) => (path.split('/').pop() ?? '').replace(/\.chat$/, '')
describe('a new chat', () => {
  test('is nowhere while no space has chats on, and opening one says how to turn it on', async () => {
    account.spaces = remote(false)
    const said = vi.spyOn(busy, 'failed')
    expect(newKinds().map((one) => one.kind)).not.toContain('chat')
    expect(offeredKinds().map((one) => one.kind)).not.toContain('chat')
    await makeChat()
    openChat('/space/Team.chat')
    expect(chatsView.naming).toBeNull()
    expect(asked.spaces).toEqual([])
    expect(workspace.tabs).toHaveLength(0)
    expect(said).toHaveBeenCalledWith('Chats are off. The owner or an admin of a space turns them on in its settings.')
    account.spaces = remote(true)
    expect(newKinds().map((one) => one.kind)).toContain('chat')
  })
  test('is not made in a space whose chats are off while another space has them on', async () => {
    account.spaces = [
      ...remote(false),
      { id: 'other', name: 'Other', role: 'owner', shared: false, chats: true } as never,
    ]
    const said = vi.spyOn(busy, 'failed')
    expect(newKinds().map((one) => one.kind)).not.toContain('chat')
    expect(await makeChat('/space', 'Team')).toBeNull()
    expect(asked.spaces).toEqual([])
    expect(said).toHaveBeenCalledWith(
      'Chats are off in this space. Its owner or an admin turns them on in Settings, Space.',
    )
  })
  test("from Ctrl+T's M is named in the Chats list first, never the file list, and the name places it (#2269)", async () => {
    workspace.panel = null
    newKinds()
      .find((one) => one.kind === 'chat')
      ?.make()
    await vi.waitFor(() => expect(chatsView.naming).toBe('/space'))
    expect(workspace.panel).toBe('chats')
    expect(workspace.naming).toBeNull()
    expect(asked.spaces).toEqual([])
    expect(files.has('/space/Chat.chat')).toBe(false)
    expect(workspace.tabs).toHaveLength(0)
    await named('Launch')
    expect(asked.spaces).toEqual(['remote-space'])
    pointerAt('/space/Launch.chat')
  })
  test("from the Chats panel's plus the same, the Chats panel staying (#2269)", async () => {
    workspace.panel = 'chats'
    await makeChat()
    expect(workspace.panel).toBe('chats')
    expect(chatsView.naming).toBe('/space')
    await named('Team')
    pointerAt('/space/Team.chat')
  })
  test("from the file list's New, in the space it was asked in", async () => {
    await makeChat()
    await named('Standup')
    pointerAt('/space/Standup.chat')
  })
  test('in a folder it was asked in', async () => {
    await makeChat('/space/Work')
    expect(chatsView.naming).toBe('/space/Work')
    await named('Thesis')
    pointerAt('/space/Work/Thesis.chat')
  })
  test('and a name already there is stepped, never written over', async () => {
    files.set('/space/Team.chat', '{"v":1,"chat":"c_other"}\n')
    await workspace.loadTree()
    await makeChat()
    await named('Team')
    pointerAt('/space/Team 2.chat')
    expect(files.get('/space/Team.chat')).toBe('{"v":1,"chat":"c_other"}\n')
  })
  test('left unnamed makes nothing at all', async () => {
    await makeChat()
    chatsView.naming = null
    await nameChat('Late')
    expect(asked.spaces).toEqual([])
    expect([...files.keys()].filter((one) => one.endsWith('.chat'))).toEqual([])
    expect(workspace.tabs).toHaveLength(0)
  })
  test('named with nothing typed, takes a stepped name', async () => {
    await makeChat()
    await named('  ')
    pointerAt('/space/Chat.chat')
  })
  test('and a space the account does not hold makes no tab', async () => {
    vi.spyOn(sync, 'remoteIdFor').mockReturnValue(null)
    await makeChat()
    await named('Nowhere')
    expect(files.has('/space/Nowhere.chat')).toBe(false)
    expect(opened).toEqual([])
  })
  test('in a space shared to be read is not offered, and asks for no name', async () => {
    readOnly.add('/space')
    expect(offeredKinds().map((one) => one.kind)).not.toContain('chat')
    await makeChat()
    expect(chatsView.naming).toBeNull()
    expect(asked.spaces).toEqual([])
    expect(workspace.tabs).toHaveLength(0)
  })
  test('refused by the account, says so rather than going quietly', async () => {
    asked.refused = true
    const failed = vi.spyOn(busy, 'failed')
    await makeChat()
    await named('Refused')
    expect(failed).toHaveBeenCalled()
    expect(opened).toEqual([])
  })
})
