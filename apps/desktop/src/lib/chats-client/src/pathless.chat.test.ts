import { portProvided } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'

const CHAT = `c_${'1'.repeat(32)}`
const OTHER = `c_${'2'.repeat(32)}`
const disk = vi.hoisted(() => ({ asked: [] as string[] }))
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string) => {
    disk.asked.push(command)
    return Promise.resolve()
  },
}))
vi.mock('./http', () => ({
  listChats: async () => {
    const { chatRow } = await import('./test-account')
    return {
      chats: [
        chatRow(CHAT, { space: 'space-1', name: 'Plans', file: 'note-1', lastAt: 2000, lastSeq: 1 }),
        chatRow(OTHER, { space: 'space-2', lastAt: 1000, lastSeq: 1 }),
        chatRow(`c_${'3'.repeat(32)}`, { space: 'space-1', lastAt: null, lastSeq: 0 }),
      ],
    }
  },
  makeChat: () => Promise.resolve({ v: 1, chat: CHAT }),
}))
const { chats } = await import('./store.svelte')
const { makeIn } = await import('./account-chats')
const { account } = await import('../../accounts/src/api')
const { chatsOn } = await import('../../gates/src/api')
beforeEach(async () => {
  disk.asked = []
  await chats.forget()
  await chats.start('account-1')
})
test('the Chat app has no files to place a chat in, and chats are always on in it', () => {
  expect(portProvided('chats.places')).toBe(false)
  expect(chatsOn()).toBe(true)
  expect(chatsOn('orden')).toBe(false)
  expect(chatsOn('notes')).toBe(false)
})
test('every chat of the account is listed by the name the server gives it, with its space and no path, but none that has neither a file nor a word', () => {
  expect(chats.list.map((one) => [one.id, one.name, one.space, one.path, one.root])).toEqual([
    [CHAT, 'Plans', 'space-1', null, null],
    [OTHER, null, 'space-2', null, null],
  ])
})
test('nothing looks for pointer files, reads one or makes one', async () => {
  expect(chats.pointed).toBeNull()
  expect(await chats.chatAt('/space/Plans.chat')).toBeNull()
  expect(await chats.make('/space', 'New')).toBeNull()
  expect(await chats.noteReach(CHAT, '/space/Note.md')).toBeNull()
  expect(disk.asked).toEqual([])
  expect(chats.list.map((one) => one.id)).toEqual([CHAT, OTHER])
})
test('a new chat whose file was written though the answer was lost is that chat, under its own name (lxorb/orden-issues#3008)', async () => {
  const sent: { path: string; content: string }[] = []
  vi.stubGlobal('fetch', (_url: string, { body }: { body: string }) => {
    sent.push(JSON.parse(body))
    const [first] = sent
    if (sent.length === 1) return Promise.reject(new TypeError('Failed to fetch'))
    const there = { error: 'a note already lives there', content: first?.content }
    return Promise.resolve(new Response(JSON.stringify(there), { status: 409 }))
  })
  account.token = 'token'
  expect(await makeIn('space-1', 'Plans', null)).toBe(CHAT)
  expect(sent.map((one) => one.path)).toEqual(['Plans.chat', 'Plans.chat'])
  account.token = null
  vi.unstubAllGlobals()
})
