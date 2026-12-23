import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const CHAT = `c_${'1'.repeat(32)}`
const sent = vi.hoisted(() => ({ by: [] as string[], online: true }))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isNative: false,
  isDesktop: false,
  invoke: () => Promise.resolve(),
}))
vi.mock('./http', async (importOriginal) => {
  const { account } = await import('../../accounts/src/account.svelte')
  return {
    ...(await importOriginal<typeof import('./http')>()),
    listChats: () => Promise.resolve(null),
    eventsOf: () => Promise.resolve(null),
    stateOf: () => Promise.resolve(null),
    postRead: () => Promise.resolve(true),
    sendEvents: (_chat: string, events: { id: string }[]) => {
      if (!sent.online) return Promise.resolve(null)
      sent.by.push(account.user?.id ?? '')
      return Promise.resolve({ results: events.map((one, at) => ({ id: one.id, seq: at + 1 })) })
    },
  }
})
const { chats } = await import('./store.svelte')
const { account } = await import('../../accounts/src/account.svelte')
const signedIn = (id: string) => {
  account.user = { id, email: `${id}@example.com`, name: null }
}
beforeEach(() => {
  Object.assign(sent, { by: [], online: true })
})
afterEach(() => chats.forget(true))
test('what one account queued is not sent while another account is signed in', async () => {
  signedIn('ana')
  await chats.start('ana')
  signedIn('bo')
  await chats.send(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'from ana' })
  expect(sent.by).toEqual([])
})
test('what the signed-in account queued is sent, also when the page closed before it could be', async () => {
  signedIn('ana')
  await chats.start('ana')
  sent.online = false
  await chats.send(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'from ana' })
  await chats.start(null)
  sent.online = true
  await chats.start('ana')
  await vi.waitFor(() => expect(sent.by).toEqual(['ana']))
})
