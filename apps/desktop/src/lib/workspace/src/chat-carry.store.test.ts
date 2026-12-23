import { chatText } from '@orden/chats'
import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

const CHAT = `c_${'1'.repeat(32)}`
const asked = vi.hoisted(() => ({
  moves: [] as [string, string][],
  spaces: new Map<string, string>(),
  answer: (): Promise<boolean> => Promise.resolve(true),
}))
vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.mock('../../chats-client/src/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../chats-client/src/http')>()),
  moveChat: async (chat: string, space: string) => {
    asked.moves.push([chat, space])
    const answer = await asked.answer()
    if (answer) asked.spaces.set(chat, space)
    return answer
  },
  listChats: () => Promise.resolve({ chats: [...asked.spaces].map(([id, space]) => ({ id, space }) as never) }),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./workspace.svelte')
await import('../../workspace-ports')
const { account } = await import('../../accounts/src/account.svelte')
const { sync } = await import('../../sync-store/src/api')
const { ApiError } = await import('../../accounts/src/client')
const { failed } = await import('./notices.svelte')
const { spacesOfPaths } = await import('../../tab-strip/src/to-space')
const { ownPointersOf } = await import('../../chats-client/src/places')
const { prompt } = await import('../../ui-kit/src/prompt.svelte')
const SHARED = '/spaces/Team'
const OWNERS = '/spaces/Lab'
const MINE = '/spaces/Mine'
const POINTER = `${SHARED}/Plans.chat`
const space = (id: string, role: 'owner' | 'write', people: string[] = []) =>
  ({ id, name: id, role, shared: role !== 'owner', people }) as never
beforeEach(async () => {
  disk.reset()
  for (const root of [SHARED, OWNERS, MINE]) disk.folders.add(root)
  disk.files.set(POINTER, chatText({ v: 1, chat: CHAT }))
  disk.files.set(`${SHARED}/Plan.md`, '# Plan\n')
  workspace.changeSpaces(() => [
    { id: 'team', name: 'Team', root: SHARED },
    { id: 'lab', name: 'Lab', root: OWNERS },
    { id: 'mine', name: 'Mine', root: MINE },
  ])
  workspace.activeSpaceId = 'team'
  workspace.tabs = []
  workspace.undone.stack = []
  account.user = { id: 'u-me', email: 'me@example.com' } as never
  account.spaces = [
    space('r-team', 'write', ['u-owner']),
    space('r-lab', 'write', ['u-owner', 'u-other']),
    space('r-mine', 'owner'),
  ]
  const remote: Record<string, string> = { [SHARED]: 'r-team', [OWNERS]: 'r-lab', [MINE]: 'r-mine' }
  vi.spyOn(sync, 'remoteIdFor').mockImplementation((root: string) => remote[root] ?? null)
  asked.moves = []
  asked.spaces = new Map([[CHAT, 'r-team']])
  asked.answer = () => Promise.resolve(true)
  ownPointersOf('u-me').keep(CHAT, POINTER)
  vi.spyOn(prompt, 'choose').mockResolvedValue('chat')
  failed.dismiss()
  await workspace.loadTree()
})
const there = (path: string) => disk.files.has(path)
test('a writer is offered only the owner’s other spaces for a chat, any for a note', () => {
  expect(spacesOfPaths([POINTER]).map((one) => one.id)).toEqual(['lab'])
  expect(spacesOfPaths([`${SHARED}/Plan.md`]).map((one) => one.id)).toEqual(['lab', 'mine'])
})
test('carried into the writer’s own space anyway, nothing moves and nothing is asked', async () => {
  await workspace.moveMany([POINTER], MINE).catch(() => undefined)
  expect(there(POINTER)).toBe(true)
  expect(there(`${MINE}/Plans.chat`)).toBe(false)
  expect(asked.moves).toEqual([])
  expect(failed.now).not.toBeNull()
})
test('the account refusing a move the device thought fine, the pointer stays', async () => {
  asked.answer = () => Promise.reject(new ApiError(403, 'only the owner can do that'))
  await workspace.moveMany([POINTER], OWNERS).catch(() => undefined)
  expect(asked.moves).toEqual([[CHAT, 'r-lab']])
  expect(there(POINTER)).toBe(true)
  expect(there(`${OWNERS}/Plans.chat`)).toBe(false)
  expect(failed.now).not.toBeNull()
})
test('into another of the owner’s spaces, the chat moves on the account, then the file', async () => {
  await workspace.moveMany([POINTER], OWNERS)
  expect(asked.moves).toEqual([[CHAT, 'r-lab']])
  expect(there(POINTER)).toBe(false)
  expect(there(`${OWNERS}/Plans.chat`)).toBe(true)
  expect(failed.now).toBeNull()
})
test('a folder holding a pointer is a pointer carried', async () => {
  disk.folders.add(`${SHARED}/Projects`)
  disk.files.set(`${SHARED}/Projects/Plans.chat`, chatText({ v: 1, chat: CHAT }))
  disk.files.delete(POINTER)
  ownPointersOf('u-me').keep(CHAT, `${SHARED}/Projects/Plans.chat`)
  await workspace.loadTree()
  expect(spacesOfPaths([`${SHARED}/Projects`]).map((one) => one.id)).toEqual(['lab'])
  await workspace.moveMany([`${SHARED}/Projects`], MINE).catch(() => undefined)
  expect(there(`${SHARED}/Projects/Plans.chat`)).toBe(true)
})
test('a name already taken there, the account is not asked and nothing moves', async () => {
  disk.files.set(`${OWNERS}/Plans.chat`, chatText({ v: 1, chat: `c_${'2'.repeat(32)}` }))
  await workspace.loadTree()
  await workspace.moveMany([POINTER], OWNERS).catch(() => undefined)
  expect(asked.moves).toEqual([])
  expect(there(POINTER)).toBe(true)
})
test('the file refused after the chat moved, the chat is moved back', async () => {
  const real = disk.invoke
  vi.spyOn(disk, 'invoke').mockImplementation((command, args) => {
    if (command === 'rename_note') throw new Error('something already lives there')
    return real(command, args)
  })
  await workspace.moveMany([POINTER], OWNERS).catch(() => undefined)
  vi.mocked(disk.invoke).mockRestore()
  expect(asked.moves).toEqual([
    [CHAT, 'r-lab'],
    [CHAT, 'r-team'],
  ])
  expect(there(POINTER)).toBe(true)
})
test('a move between spaces undone moves the chat back first', async () => {
  const { undoLastFileAction } = await import('./undoing')
  await workspace.moveMany([POINTER], OWNERS)
  await undoLastFileAction(workspace)
  expect(there(POINTER)).toBe(true)
  expect(asked.moves).toEqual([
    [CHAT, 'r-lab'],
    [CHAT, 'r-team'],
  ])
})
test('the account refusing the way back, the undo stays to be asked for again', async () => {
  const { undoLastFileAction } = await import('./undoing')
  await workspace.moveMany([POINTER], OWNERS)
  asked.answer = () => Promise.reject(new ApiError(403, 'only the owner can do that'))
  await undoLastFileAction(workspace)
  expect(there(`${OWNERS}/Plans.chat`)).toBe(true)
  expect(there(POINTER)).toBe(false)
  expect(workspace.undone.last).not.toBeNull()
})
test('a folder’s move between spaces undone moves the chats in it back too', async () => {
  const { undoLastFileAction } = await import('./undoing')
  disk.folders.add(`${SHARED}/Proj`)
  disk.files.set(`${SHARED}/Proj/Plans.chat`, chatText({ v: 1, chat: CHAT }))
  disk.files.delete(POINTER)
  ownPointersOf('u-me').keep(CHAT, `${SHARED}/Proj/Plans.chat`)
  await workspace.loadTree()
  await workspace.moveMany([`${SHARED}/Proj`], OWNERS)
  await undoLastFileAction(workspace)
  expect(there(`${SHARED}/Proj/Plans.chat`)).toBe(true)
  expect(asked.moves).toEqual([
    [CHAT, 'r-lab'],
    [CHAT, 'r-team'],
  ])
})
test('a folder of a space not open moved into another, the chats in it go along', async () => {
  disk.folders.add(`${OWNERS}/Proj`)
  disk.files.set(`${OWNERS}/Proj/Plans.chat`, chatText({ v: 1, chat: CHAT }))
  asked.spaces.set(CHAT, 'r-lab')
  ownPointersOf('u-me').keep(CHAT, `${OWNERS}/Proj/Plans.chat`)
  await workspace.move(`${OWNERS}/Proj`, SHARED)
  expect(there(`${SHARED}/Proj/Plans.chat`)).toBe(true)
  expect(asked.moves).toEqual([[CHAT, 'r-team']])
})
