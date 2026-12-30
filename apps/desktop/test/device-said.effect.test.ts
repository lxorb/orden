import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { account, api } from '../src/lib/accounts/src/api'
import { chatsOnAccount } from '../src/lib/chats-client/src/api'
import { deviceHere } from '../src/lib/hub/src/api'
import { wakeScratchpad } from '../src/lib/scratchpad/src/api'
import { memoryStorage } from './storage'

const chat = { v: 1, chat: `c_${'1'.repeat(32)}` }
const NEITHER = [null, null]
let said: Record<string, (string | null)[]>
beforeEach(() => {
  said = {}
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    const asked = `${init.method ?? 'GET'} ${new URL(url).pathname}`
    said[asked] = ['x-orden-device', 'x-orden-device-id'].map((name) => headers.get(name))
    return Promise.resolve(Response.json(asked === 'POST /v2/chats' ? chat : {}))
  })
  account.token = 'token-ana'
  account.user = { id: 'ana', email: 'ana@example.com', name: null }
})
afterEach(() => {
  account.token = null
  account.user = null
  vi.unstubAllGlobals()
})
test('a write whose change this device has says its name and its id; a note it has yet to hear of says neither (lxorb/orden-issues#3432)', async () => {
  await wakeScratchpad()
  await vi.waitFor(() => expect(said).toHaveProperty('POST /v2/pad'))
  expect(await (await chatsOnAccount()).makeIn('space', 'Plans', null)).toBe(chat.chat)
  await api.writeNote(account.signIn!, 'n1', 'Plans.chat', '', 1)
  await api.makeShared(account.signIn!, 'n1', 'Plan.md', '')
  const both = [expect.any(String), await deviceHere()]
  expect(said).toMatchObject({
    'POST /v2/pad': both,
    'POST /v2/chats': both,
    'POST /v1/spaces/space/notes': NEITHER,
    'PUT /v1/notes/n1': NEITHER,
    'POST /v1/shared/n1/notes': NEITHER,
  })
})
test('signing in says the name alone, for no device has an account yet', async () => {
  await api.verifyCode('ana@example.com', '123456')
  expect(said['POST /v1/auth/verify']).toEqual([expect.any(String), null])
})
