import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  isNative: true,
}))
const { MemoryServer } = await import('./memory-server')

test('a message older than the part of a chat this device holds is found, and read around, and without an answer the held part is searched', async () => {
  const server = new MemoryServer('user:me')
  const chat = server.add('/space/Long.chat', [{ who: 'user:me', name: 'Me', role: 'owner' }])
  const first = server.speak(chat, 'user:me', 'the first words')
  for (let at = 0; at < 149; at++) server.speak(chat, 'user:me', `later words ${String(at)}`)
  const last = server.speak(chat, 'user:me', 'later words 149')
  const chats = await server.store()
  await vi.waitFor(async () => expect(await chats.message(chat, last)).not.toBeNull())
  expect(await chats.message(chat, first)).toBeNull()
  const found = async (words: string) => (await chats.search(words))?.map((one) => one.message.body)
  expect(await found('first')).toEqual(['the first words'])
  vi.spyOn(server, 'searchOnAccount').mockRejectedValue(new Error('offline'))
  expect(await found('149')).toEqual(['later words 149'])
  expect((await chats.history(chat, { around: first, limit: 4 })).map((one) => one.body)).toContain('the first words')
  expect(await found('first')).toEqual(['the first words'])
})
