import type { Message, Who } from '@orden/chats'
import type { ChatList } from '@orden/chats/wire'
import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'
import { settle } from '../../../../test/effects/settle'
import { MemoryCache } from './cache'

const ME: Who = 'user:me'
const ANA: Who = 'user:ana'
const BEN: Who = 'user:ben'
const settings = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(settings))
const { MemoryServer } = await import('./memory-server')
const { storeOn } = await import('./store.svelte')
let server: InstanceType<typeof MemoryServer>
let chats: Awaited<ReturnType<(typeof server)['store']>>
let chat: string
let theirs: string
const bodies = (messages: readonly Message[]) => messages.map((one) => one.body)
beforeEach(async () => {
  settings.clear()
  server = new MemoryServer(ME)
  chat = server.add(
    '/space/Lunch.chat',
    [ME, ANA, BEN].map((who) => ({ who, name: who, role: 'write' })),
  )
  server.speak(chat, ANA, 'Morning')
  const target = server.speak(chat, ME, 'Lunch?')
  await server.changeRow(chat, { readSeq: 0, back: true })
  theirs = server.speak(chat, BEN, 'Buy my course')
  for (const who of [ANA, BEN])
    server.place(chat, who, { kind: 'react', id: server.id(), target, emoji: '👍', on: true })
  chats = await server.store()
})
test('blocking somebody at once hides what they wrote and gave in an open chat, taking the block off brings it back, with what they wrote meanwhile', async () => {
  const view = chats.open(chat)
  await vi.waitFor(() => expect(view.messages).toHaveLength(3))
  expect(await chats.block(BEN)).toBe(true)
  expect((await server.listChats()).blocked).toEqual([BEN])
  await vi.waitFor(() => expect(bodies(view.messages)).toEqual(['Morning', 'Lunch?']))
  expect(view.messages[1]?.reactions).toEqual({ '👍': [ANA] })
  expect([chats.blocked, chats.hides(BEN), chats.hides(ANA)]).toEqual([[BEN], true, false])
  server.speak(chat, BEN, 'While blocked')
  server.speak(chat, ANA, 'After it')
  await vi.waitFor(() => expect(bodies(view.messages)).toEqual(['Morning', 'Lunch?', 'After it']))
  expect(await chats.unblock(BEN)).toBe(true)
  await vi.waitFor(() =>
    expect(bodies(view.messages)).toEqual(['Morning', 'Lunch?', 'Buy my course', 'While blocked', 'After it']),
  )
  await vi.waitFor(() => expect(view.messages[1]?.reactions).toEqual({ '👍': [ANA, BEN] }))
  view.close()
})
test('a reply of theirs is not counted once they are blocked, and is again once the block is off', async () => {
  const asked = server.speak(chat, ANA, 'Anyone?')
  server.speak(chat, BEN, 'Me, for a fee', { parent: asked })
  const view = chats.open(chat)
  const replies = () => view.messages.find((one) => one.id === asked)?.replies
  await vi.waitFor(() => expect(replies()).toBe(1))
  await chats.block(BEN)
  await vi.waitFor(() => expect(replies()).toBe(0))
  await chats.unblock(BEN)
  await vi.waitFor(() => expect(replies()).toBe(1))
  view.close()
})
test('what a blocked person wrote is not counted as unread, not found by a search and not heard as new', async () => {
  const view = chats.open(chat)
  await vi.waitFor(() => expect(chats.entry(chat)?.unread).toBe(2))
  await chats.block(BEN)
  await vi.waitFor(() => expect(chats.entry(chat)?.unread).toBe(1))
  expect(await chats.search('course')).toEqual([])
  expect(await chats.message(chat, theirs)).toBeNull()
  const heard: string[] = []
  const stop = chats.heard((_chat, messages) => heard.push(...bodies(messages)))
  server.speak(chat, BEN, 'Last chance')
  server.speak(chat, ANA, 'See you at one')
  await vi.waitFor(() => expect(heard).toEqual(['See you at one']))
  stop()
  view.close()
})
test('a chat read to its end has no mark in the list once its messages have come (lxorb/orden-issues#2785)', async () => {
  await server.changeRow(chat, { readSeq: 3, back: false })
  const page = await server.stateOf(chat)
  let come = (_page: typeof page): void => undefined
  vi.spyOn(server, 'stateOf').mockReturnValueOnce(new Promise((answer) => (come = answer)))
  const cache = new MemoryCache()
  const other = storeOn({
    server,
    me: () => ME,
    places: () => Promise.resolve(null),
    cache: () => Promise.resolve(cache),
  })
  await other.start('me')
  await settle()
  expect(other.entry(chat)?.unread).toBe(1)
  come(page)
  await vi.waitFor(() => expect(other.entry(chat)?.unread).toBe(0))
})
test('the list of blocked people comes from the account, so another device’s block hides here too', async () => {
  await server.putBlock(BEN)
  await chats.reconnected()
  await vi.waitFor(() => expect(chats.hides(BEN)).toBe(true))
})
test('a block outlives a list the account gave before it, which is asked for again, and never reaches the account signed in after', async () => {
  let list = (_said: ChatList): void => undefined
  const listed = vi.spyOn(server, 'listChats').mockReturnValueOnce(new Promise((answer) => (list = answer)))
  const again = chats.reconnected()
  await vi.waitFor(() => expect(listed).toHaveBeenCalled())
  await chats.block(BEN)
  await server.putBlock(ANA)
  list({ chats: [], blocked: [] })
  await again
  expect(chats.hides(BEN)).toBe(true)
  await vi.waitFor(() => expect([...chats.blocked].sort()).toEqual([ANA, BEN]))
  let take = (_done: boolean): void => undefined
  vi.spyOn(server, 'putBlock').mockReturnValue(new Promise((answer) => (take = answer)))
  const asked = chats.block('user:cem')
  listed.mockResolvedValue({ chats: [], blocked: [] })
  await chats.start('other')
  take(true)
  expect(await asked).toBe(true)
  expect(chats.blocked).toEqual([])
})
test('with no network the last known list still hides, and a block the account did not take hides nothing', async () => {
  await chats.block(BEN)
  await chats.start(null)
  vi.spyOn(server, 'listChats').mockRejectedValue(new Error('offline'))
  vi.spyOn(server, 'putBlock').mockResolvedValue(false)
  vi.spyOn(server, 'dropBlock').mockResolvedValue(false)
  await chats.start('me')
  expect(chats.hides(BEN)).toBe(true)
  expect(await chats.block(ANA)).toBe(false)
  expect(chats.hides(ANA)).toBe(false)
  expect(await chats.unblock(BEN)).toBe(false)
  expect(chats.hides(BEN)).toBe(true)
})
test('nobody blocks themselves', async () => {
  expect(await chats.block(ME)).toBe(false)
  expect((await server.listChats()).blocked).toEqual([])
})
