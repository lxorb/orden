import type { ChatPlacesHeard } from '@orden/contracts'
import { expect, test, vi } from 'vitest'

const CHAT = `c_${'1'.repeat(32)}`
const meta = { topic: '', posting: 'writers', slowmode: 0 }
const row = { id: CHAT, space: 'space', role: 'write', members: 2, lastSeq: 0, lastAt: null, lastBy: null }
const listed = { ...row, readSeq: 0, mentions: 0, notify: null, mutedUntil: null, meta }
const server = vi.hoisted(() => ({ reminders: [] as unknown[] }))
vi.mock('../../accounts/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/api')>()),
  request: (path: string) => {
    if (path === '/v2/chats/reminders') return Promise.resolve(server.reminders.shift())
    return Promise.resolve(path === '/v2/chats' ? { chats: [listed] } : {})
  },
}))
test.each(['online', 'focus'])('chats that could not be found at the start are found at the next %s', async (next) => {
  vi.resetModules()
  server.reminders = [null, { reminders: [] }]
  const { providePort } = await import('@orden/contracts')
  const looks = { failing: true, count: 0 }
  const heard: ChatPlacesHeard[] = []
  providePort('chats.places', {
    load: () => {
      looks.count += 1
      if (looks.failing) return Promise.reject(new Error('the files could not be reached'))
      return Promise.resolve({
        rootOf: () => '/space',
        remoteOf: () => 'space',
        nudge: () => undefined,
        retired: () => false,
        find: () => Promise.resolve(new Map([[CHAT, { root: '/space', path: '/space/Plans.chat' }]])),
        follow: (one: ChatPlacesHeard) => void heard.push(one),
      } as never)
    },
  })
  const { chatSpaces } = await import('../../gates/src/api')
  chatSpaces.everywhere = true
  const { account } = await import('../../accounts/src/api')
  account.token = 'token-ana'
  account.user = { id: 'ana', email: 'ana@example.com', name: null }
  const { chatStore, wakeChats } = await import('../src/api')
  const { chats } = await chatStore()
  await wakeChats()
  await vi.waitFor(() => expect(looks.count).toBe(1))
  expect([chats.accountId, chats.list, heard.length]).toEqual([null, [], 0])
  window.dispatchEvent(new Event(next))
  await vi.waitFor(() => expect(looks.count).toBe(2))
  expect(chats.accountId).toBeNull()
  looks.failing = false
  window.dispatchEvent(new Event(next))
  await vi.waitFor(() => expect(chats.list.map((one) => one.name)).toEqual(['Plans']))
  window.dispatchEvent(new Event(next))
  await vi.waitFor(() => {
    chats.relisted()
    expect(server.reminders).toHaveLength(0)
  })
  expect([chats.accountId, heard.length, looks.count]).toEqual(['ana', 1, 3])
  await chats.forget()
})
