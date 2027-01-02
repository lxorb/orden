import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import type { ChatPlace, ChatPlaces, Entry } from '@orden/contracts'
import { serveSyncStore } from '../../../../test/sync-store'
import { comesBack, goesAway } from '../../../../test/away'
import { elapse } from '../../../../test/effects/settle'
import { stands } from '../../../../test/look'

const CHAT = `c_${'1'.repeat(32)}`
const POINTER = '/space/Plans.chat'
const account = vi.hoisted(() => ({
  chats: [] as string[],
  space: 'space-1',
  heard: true,
  sends: (): Promise<unknown> => Promise.resolve(null),
}))
const moves = vi.hoisted(() => [] as string[])
const disk = vi.hoisted(() => ({
  pointers: new Map<string, string>(),
  unreadable: [] as string[],
  meanwhile: () => Promise.resolve(),
}))
const store = vi.hoisted(() => ({
  remoteIdFor: (root: string) => ({ '/space': 'space-1', '/other': 'space-2', '/third': 'space-3' })[root] ?? null,
  nudge: vi.fn(),
  tracked: () => null,
  roleKept: () => null,
}))
vi.mock('../../sync-store/src/api', () => ({ sync: store }))
serveSyncStore(store)
vi.mock('../../platform/src/api', async (original) =>
  (await import('../../../../test/away')).awayFrom(await original<typeof import('../../platform/src/api')>()),
)
vi.mock('../../platform/src/tauri', () => ({
  isNative: false,
  isDesktop: false,
  invoke: (command: string, args?: { root?: string; path?: string }) => {
    if (command === 'read_tree') return Promise.resolve(treeOf(args?.root ?? ''))
    const kind = command === 'file_stamp' || command === 'root_there'
    return Promise.resolve(kind ? stands(command, treeOf(args?.path ?? '')) : undefined)
  },
}))
vi.mock('./http', () => ({
  listChats: async () => {
    const { chatRow } = await import('./test-account')
    if (!account.heard) throw new Error('offline')
    const more = { space: account.space, role: 'owner' as const, members: 1 }
    return { chats: account.chats.map((id) => chatRow(id, more)) }
  },
  eventsOf: () => Promise.resolve(null),
  sendEvents: () => account.sends(),
  moveChat: (chat: string, space: string) => {
    moves.push(`${chat} ${space}`)
    return Promise.resolve(true)
  },
  stateOf: () => Promise.resolve(null),
}))
const find: ChatPlaces['find'] = async (rank, unread) => {
  const found = new Map<string, ChatPlace>()
  for (const space of workspace.spaces) {
    if (disk.unreadable.includes(space.root)) {
      unread(space.root)
      continue
    }
    for (const [path, chat] of [...disk.pointers].sort()) {
      if (!path.startsWith(`${space.root}/`)) continue
      const place = { root: space.root, path }
      const held = found.get(chat)
      if (!held || rank(chat, place) > rank(chat, held)) found.set(chat, place)
    }
  }
  await disk.meanwhile()
  return found
}
vi.mock('./where', async () => {
  const { placesHere } = await import('./places-here.svelte')
  const read = (path: string) => Promise.resolve(disk.pointers.get(path) ?? null)
  return { places: () => Promise.resolve({ ...placesHere, find, read, follow: () => undefined }) }
})
function treeOf(path: string): Entry {
  const under = [...disk.pointers.keys()].filter((one) => one.startsWith(`${path}/`))
  const names = new Set(under.map((one) => one.slice(path.length + 1).split('/')[0]))
  const children = [...names].map((name) => treeOf(`${path}/${name}`))
  const name = path.slice(path.lastIndexOf('/') + 1)
  return { path, name, is_dir: under.length > 0, modified: 0, created: 0, children }
}
const { chats } = await import('./store.svelte')
const { account: signedIn } = await import('../../accounts/src/api')
const { failed, workspace } = await import('../../workspace/src/api')
const { chatsCarried } = await import('./leaving')
const { prompt } = await import('../../ui-kit/src/prompt.svelte')
const SPACES = [
  { id: 'space-1', name: 'Space', root: '/space' },
  { id: 'space-2', name: 'Other', root: '/other' },
  { id: 'space-3', name: 'Third', root: '/third' },
]
function startAs(id: string): Promise<void> {
  signedIn.user = { id, email: `${id}@example.com`, name: null }
  return chats.start(id)
}
beforeEach(async () => {
  account.space = 'space-1'
  account.heard = true
  workspace.changeSpaces(() => [...SPACES])
  await chats.forget()
  account.chats = [CHAT]
  disk.pointers = new Map([[POINTER, CHAT]])
  disk.unreadable = []
  moves.length = 0
  await startAs('account-1')
})
const paths = () => chats.list.map((one) => one.path)
const heard = chats.placesHeard
const placed = () => chats.pointed?.at(CHAT)?.path
const rescan = () => heard.lookAgain()
const OTHER_FIRST = [1, 0, 2].flatMap((at) => SPACES.slice(at, at + 1))
async function came(path: string) {
  disk.pointers.set(path, CHAT)
  await heard.moved(null, path)
}
async function went(path: string) {
  disk.pointers.delete(path)
  await heard.moved(path, null)
}
async function moved(from: string, to: string) {
  disk.pointers.delete(from)
  disk.pointers.set(to, CHAT)
  await heard.moved(from, to)
}
test('a chat whose pointer has not come asks the sync no more while the phone has the app in the background, and once when it is back', async () => {
  vi.useFakeTimers()
  try {
    await chats.forget()
    disk.pointers.clear()
    store.nudge.mockClear()
    await startAs('account-1')
    expect(store.nudge).toHaveBeenCalledOnce()
    store.nudge.mockClear()
    goesAway()
    await elapse(60 * 60_000)
    expect(store.nudge).not.toHaveBeenCalled()
    comesBack()
    await elapse(0)
    expect(store.nudge).toHaveBeenCalledOnce()
  } finally {
    vi.useRealTimers()
  }
})
test('what you may do in a shared chat is what the account says, also while a message is on its way or waits offline (lxorb/orden-issues#3521)', async () => {
  disk.pointers.clear()
  await startAs('guest-of-a-chat')
  const view = chats.open(CHAT)
  const seen = () => [view.role, view.pending.length, chats.list.length]
  const before = seen()
  let fail: (why: Error) => void = () => undefined
  const asked = vi.fn(() => new Promise<unknown>((_, reject) => (fail = reject)))
  account.sends = asked
  await chats.post(CHAT, { body: 'hello', account: chats.accountId })
  await vi.waitFor(() => expect(asked).toHaveBeenCalled())
  const sending = seen()
  fail(new TypeError('Failed to fetch'))
  await chats.reconnected()
  expect([before, sending, seen()]).toEqual([
    ['owner', 0, 0],
    ['owner', 1, 0],
    ['owner', 1, 0],
  ])
})
test('a pointer copied into another space leaves its chat where it lives', async () => {
  await came('/other/Plans.chat')
  expect(moves).toEqual([])
  expect(paths()).toEqual([POINTER])
})
test('a pointer duplicated beside itself leaves the chat listed at its own, scanned again too', async () => {
  await came('/space/Plans copy.chat')
  expect(paths()).toEqual([POINTER])
  await rescan()
  expect(paths()).toEqual([POINTER])
})
test('a copy undone leaves the chat listed', async () => {
  await came('/other/Plans.chat')
  await went('/other/Plans.chat')
  expect(paths()).toEqual([POINTER])
})
test('a copy in a space listed first, scanned again and renamed there, moves nothing', async () => {
  workspace.changeSpaces(() => OTHER_FIRST)
  await came('/other/Plans.chat')
  await rescan()
  expect(paths()).toEqual([POINTER])
  await moved('/other/Plans.chat', '/other/Renamed.chat')
  expect(moves).toEqual([])
  expect(paths()).toEqual([POINTER])
})
test('the original deleted while a copy is in another space, the copy renamed moves nothing', async () => {
  await came('/other/Plans.chat')
  await went(POINTER)
  await moved('/other/Plans.chat', '/other/Renamed.chat')
  await moved('/other/Renamed.chat', '/other/Again.chat')
  expect(moves).toEqual([])
})
test('the original deleted while a copy is in another space, scanned again, the copy renamed moves nothing', async () => {
  await came('/other/Plans.chat')
  await went(POINTER)
  await rescan()
  await moved('/other/Plans.chat', '/other/Renamed.chat')
  expect(moves).toEqual([])
})
test('the original put back after a scan placed the chat at a copy is its place again', async () => {
  await came('/other/Plans.chat')
  await went(POINTER)
  await rescan()
  await came(POINTER)
  expect(placed()).toBe(POINTER)
  expect(paths()).toEqual([POINTER])
})
test("the chat's own pointer moved is listed where it went, and the file op moves nothing", async () => {
  await moved(POINTER, '/other/Plans.chat')
  expect(moves).toEqual([])
  expect(paths()).toEqual(['/other/Plans.chat'])
})
test('a chat renamed while the spaces are being read is listed under its new name, and that pointer is its own', async () => {
  disk.meanwhile = () => {
    disk.meanwhile = () => Promise.resolve()
    return moved(POINTER, '/space/Renamed.chat')
  }
  await rescan()
  expect(paths()).toEqual(['/space/Renamed.chat'])
  await came('/space/Another.chat')
  await rescan()
  expect(paths()).toEqual(['/space/Renamed.chat'])
})
test("the chat's own pointer carried into another space asks, and told to, moves the chat there", async () => {
  expect((await carried(POINTER, '/other', 'chat')).asked).not.toBeNull()
  expect(moves).toEqual([`${CHAT} space-2`])
})
test('a duplicate carried into another space moves the file, never the chat', async () => {
  await came('/space/Plans copy.chat')
  await rescan()
  expect((await carried('/space/Plans copy.chat', '/other', 'chat')).asked).toBeNull()
  expect(moves).toEqual([])
})
test('a copy in another space carried on, its original deleted, never moves the chat', async () => {
  await came('/other/Plans.chat')
  await went(POINTER)
  await rescan()
  expect((await carried('/other/Plans.chat', '/third', 'chat')).asked).toBeNull()
  expect(moves).toEqual([])
})
test('before the chats have started, a copy in another space carried on moves nothing', async () => {
  await came('/other/Plans.chat')
  await chats.forget()
  expect((await carried('/other/Plans.chat', '/third', 'chat')).asked).toBeNull()
  expect(moves).toEqual([])
})
test('after a relaunch, a duplicate beside its original carried away moves nothing', async () => {
  await came('/space/Plans copy.chat')
  await rescan()
  await chats.forget()
  await startAs('account-1')
  expect((await carried('/space/Plans copy.chat', '/other', 'chat')).asked).toBeNull()
  expect(placed()).toBe(POINTER)
  expect(moves).toEqual([])
})
test('after a relaunch, the original beside a duplicate carried away carries its chat', async () => {
  await came('/space/Plans copy.chat')
  await chats.forget()
  await startAs('account-1')
  expect((await carried(POINTER, '/other', 'chat')).asked).not.toBeNull()
  expect(moves).toEqual([`${CHAT} space-2`])
})
test.each([
  ['a move into another space undone before the listing has heard brings the chat back', 'space'],
  ['a move on into a third space before the listing has heard takes the chat along', 'third'],
])('%s', async (_, to) => {
  expect((await carried(POINTER, '/other', 'chat')).asked).not.toBeNull()
  account.space = 'space-2'
  account.heard = false
  await moved(POINTER, '/other/Plans.chat')
  expect((await carried('/other/Plans.chat', `/${to}`, 'chat')).asked).not.toBeNull()
  const space = SPACES.find((one) => one.root === `/${to}`)?.id
  expect(moves).toEqual([`${CHAT} space-2`, `${CHAT} ${space}`])
})
test('a chat the listing had not heard of yet is carried by its pointer', async () => {
  account.chats = []
  disk.pointers = new Map()
  await chats.forget()
  await startAs('account-1')
  disk.pointers.set('/space/New.chat', CHAT)
  account.chats = [CHAT]
  await heard.moved(null, '/space/New.chat')
  expect((await carried('/space/New.chat', '/other', 'chat')).asked).not.toBeNull()
  expect(moves).toEqual([`${CHAT} space-2`])
})
test('the account not heard and no move of its own to go by, the move is refused', async () => {
  account.heard = false
  await expect(chatsCarried(POINTER, '/other')).rejects.toThrow()
  const moved = vi.spyOn(workspace, 'move').mockResolvedValue()
  await workspace.fileMoved(POINTER, '/space/Goals.chat', 'file')
  failed.again()
  expect(moved).toHaveBeenCalledWith('/space/Goals.chat', '/other')
  moved.mockRestore()
  expect(moves).toEqual([])
})
const COPY = '/space/Plans copy.chat'
async function carried(path: string, folder: string, answer: string | null) {
  let asked: string | null = null
  const done = chatsCarried(path, folder).then(
    () => true,
    () => false,
  )
  let over = false
  void done.then(() => (over = true))
  await vi.waitFor(() => expect(prompt.open || over).toBe(true), { interval: 1 })
  if (prompt.open) {
    asked = prompt.title
    if (answer === null) prompt.dismiss()
    else prompt.pick(answer)
  }
  return { asked, went: await done }
}
const QUESTION = 'Move the chat Plans to Other?'
async function freshDevice(pointers: [string, string][] = [[COPY, CHAT]]) {
  await chats.forget()
  disk.pointers = new Map([[POINTER, CHAT], ...pointers])
  await startAs(`account-${Math.random()}`)
}
test('on a device that never saw the original alone, carrying the duplicate asks, and only the file goes', async () => {
  await freshDevice()
  const { asked, went } = await carried(COPY, '/other', 'file')
  expect(asked).toBe('Move the chat Plans copy to Other?')
  expect(went).toBe(true)
  expect(moves).toEqual([])
})
test('the kept pointer renamed away by the sync, carrying the duplicate asks before moving anything', async () => {
  await came(COPY)
  disk.pointers.delete(POINTER)
  disk.pointers.set('/space/Roadmap.chat', CHAT)
  await rescan()
  const { asked } = await carried(COPY, '/other', 'file')
  expect(asked).not.toBeNull()
  expect(moves).toEqual([])
})
test('another account signed in between, the own pointer is still known and a duplicate moves nothing', async () => {
  await came(COPY)
  const saved = new Map(disk.pointers)
  await chats.forget()
  disk.pointers = new Map()
  await startAs('account-2')
  await chats.forget()
  disk.pointers = saved
  await startAs('account-1')
  const { asked } = await carried(COPY, '/other', 'chat')
  expect(asked).toBeNull()
  expect(moves).toEqual([])
})
test('the own pointer not known, the owner telling it to, the chat goes with the pointer', async () => {
  await freshDevice()
  const { asked } = await carried(POINTER, '/other', 'chat')
  expect(asked).toBe(QUESTION)
  expect(moves).toEqual([`${CHAT} space-2`])
  expect(placed()).toBeDefined()
})
test('the own pointer not known and the question put away, nothing moves', async () => {
  await freshDevice()
  const { asked, went } = await carried(POINTER, '/other', null)
  expect(asked).toBe(QUESTION)
  expect(went).toBe(false)
  expect(moves).toEqual([])
})
test('a pointer come by the sync before any scan, its chat not placed here, asks', async () => {
  const fresh = `c_${'2'.repeat(32)}`
  account.chats = [CHAT, fresh]
  disk.pointers.set('/space/Fresh.chat', fresh)
  const { asked } = await carried('/space/Fresh.chat', '/other', 'file')
  expect(asked).toBe('Move the chat Fresh to Other?')
  expect(moves).toEqual([])
})
test('a space that would not read for one scan keeps the own pointer found in it before', async () => {
  disk.unreadable = ['/space']
  await rescan()
  disk.unreadable = []
  await came(COPY)
  await rescan()
  const { asked } = await carried(COPY, '/other', 'chat')
  expect(asked).toBeNull()
  expect(moves).toEqual([])
})
test('a chat stays in the list while the place of its pointer cannot be read, and leaves once the pointer is gone', async () => {
  disk.unreadable = ['/space']
  await rescan()
  await vi.waitFor(() => expect(paths()).toEqual([POINTER]))
  disk.unreadable = []
  disk.pointers.clear()
  await rescan()
  await vi.waitFor(() => expect(paths()).toEqual([]))
})
test('a duplicate deleted and put back by undo is still a copy: carrying it asks', async () => {
  await freshDevice()
  await went(COPY)
  await came(COPY)
  await rescan()
  const { asked } = await carried(COPY, '/other', 'file')
  expect(asked).not.toBeNull()
  expect(moves).toEqual([])
})
test('a duplicate deleted and the original duplicated again: carrying the new copy asks', async () => {
  await freshDevice()
  await went(COPY)
  await came('/space/Plans copy 2.chat')
  await rescan()
  const { asked } = await carried('/space/Plans copy 2.chat', '/other', 'file')
  expect(asked).not.toBeNull()
  expect(moves).toEqual([])
})
test('a duplicate made before the launch scan is not taken for the original', async () => {
  await chats.forget()
  disk.pointers = new Map([[POINTER, CHAT]])
  const starting = startAs(`account-${Math.random()}`)
  await came(COPY)
  await starting
  await rescan()
  const { asked } = await carried(COPY, '/other', 'file')
  expect(asked).not.toBeNull()
  expect(moves).toEqual([])
})
async function folderOf(pointers: [string, string][]) {
  await chats.forget()
  disk.pointers = new Map(pointers)
  await startAs(`account-${Math.random()}`)
}
test('a folder holding a chat twice, own pointer not known, asks once', async () => {
  await folderOf([
    ['/space/F/Plans copy.chat', CHAT],
    ['/space/F/Plans.chat', CHAT],
  ])
  const choose = vi.spyOn(prompt, 'choose').mockResolvedValue('chat')
  await chatsCarried('/space/F', '/other')
  const asked = choose.mock.calls.length
  choose.mockRestore()
  expect(asked).toBe(1)
  expect(moves).toEqual([`${CHAT} space-2`])
})
test('a folder holding two chats asks once, naming both', async () => {
  const second = `c_${'3'.repeat(32)}`
  account.chats = [CHAT, second]
  await folderOf([
    ['/space/F/Plans.chat', CHAT],
    ['/space/F/Trip.chat', second],
  ])
  const { asked } = await carried('/space/F', '/other', 'file')
  expect(asked).toBe('Move the chats Plans, Trip to Other?')
  expect(moves).toEqual([])
})
test('a folder renamed in its space takes the own pointer along, and a copy in it stays a copy', async () => {
  await chats.forget()
  disk.pointers = new Map([['/space/F/Plans.chat', CHAT]])
  await startAs(`account-${Math.random()}`)
  await came('/space/F/Plans copy.chat')
  disk.pointers = new Map([
    ['/space/G/Plans.chat', CHAT],
    ['/space/G/Plans copy.chat', CHAT],
  ])
  heard.folderMoved('/space/F', '/space/G')
  await rescan()
  const { asked } = await carried('/space/G/Plans copy.chat', '/other', 'chat')
  expect(placed()).toBe('/space/G/Plans.chat')
  expect(asked).toBeNull()
  expect(moves).toEqual([])
})
