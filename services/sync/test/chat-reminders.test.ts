import { chatPushOf } from '@orden/chats/push'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { KEPT_AFTER, MOST_REMINDERS, sendChatReminders } from '../src/sync-server-chats/src/chats/reminders'
import { forgetAccess } from '../src/sync-server/src/push/fcm'
import { chatLogs } from './chat-fakes'
import { call, chatsOn, type ShareView, signIn, type TestEnv, testEnv } from './harness'
import { hubs } from './hub-fakes'

const T0 = Date.UTC(2026, 10, 30, 12)
const MINUTE = 60_000
async function serviceAccount(): Promise<string> {
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer)
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----\n`
  return JSON.stringify({ client_email: 'orden@x.iam', private_key: pem, project_id: 'orden-test' })
}
interface Pushed {
  token: string
  data: Record<string, string>
}
interface Listed {
  id: string
  chat: string
  message: string
  at: number
  line: string
  sentAt: number | null
}
describe('a chat reminder', () => {
  let env: TestEnv
  let pushed: Pushed[]
  let owner: string
  let writer: string
  let stranger: string
  let ownerId: string
  let space: string
  let chat: string
  let counter = 0
  const reminderId = () => `rem${String(++counter).padStart(8, '0')}`
  const asked = (at: number, extra: Record<string, unknown> = {}) => ({
    chat,
    message: 'msg00000001',
    author: `user:${ownerId}`,
    seq: 3,
    line: 'Read the draft by Friday',
    at,
    ...extra,
  })
  const put = (token: string, id: string, body: unknown) =>
    call<Listed & { error?: string }>(env, `/v2/chats/reminders/${id}`, { method: 'PUT', token, body })
  const listed = async (token: string) =>
    (await call<{ reminders: Listed[] }>(env, '/v2/chats/reminders', { token })).json.reminders
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    env = testEnv()
    forgetAccess()
    const logs = chatLogs(env)
    env.CHATS = logs.CHATS
    env.HUB = hubs(env).HUB
    env.FCM_SERVICE_ACCOUNT = await serviceAccount()
    pushed = []
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString()
      if (url.includes('oauth2')) return Promise.resolve(Response.json({ access_token: 'access', expires_in: 3600 }))
      const body = JSON.parse(init?.body as string) as { message: Pushed }
      pushed.push({ token: body.message.token, data: body.message.data })
      return Promise.resolve(Response.json({ name: 'projects/orden-test/messages/1' }))
    })
    owner = await signIn(env, 'owner@example.com')
    ownerId = (await call(env, '/v1/me', { token: owner })).json.user.id
    space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Thesis' } })).json.space.id
    await chatsOn(env, owner, space)
    await call(env, `/v1/spaces/${space}/share/invite`, {
      token: owner,
      body: { email: 'writer@example.com', role: 'write' },
    })
    writer = await signIn(env, 'writer@example.com')
    stranger = await signIn(env, 'stranger@example.com')
    chat = (await call<{ chat: string }>(env, '/v2/chats', { token: owner, body: { space } })).json.chat
    for (const [token, name, app] of [
      [writer, 'writer-chat', 'chat'],
      [writer, 'writer-orden', undefined],
      [owner, 'owner-chat', 'chat'],
    ] as const) {
      await call(env, '/v2/push/targets', { token, body: { kind: 'fcm', token: name, ...(app ? { app } : {}) } })
    }
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    env.close()
  })
  test('is kept for its setter alone and listed until cancelled', async () => {
    const id = reminderId()
    const set = await put(writer, id, asked(T0 + 30 * MINUTE))
    expect(set.status).toBe(200)
    expect(await listed(writer)).toEqual([
      expect.objectContaining({ id, chat, message: 'msg00000001', at: T0 + 30 * MINUTE, sentAt: null }),
    ])
    expect(await listed(owner)).toEqual([])
    await call(env, `/v2/chats/reminders/${id}`, { method: 'DELETE', token: owner })
    expect(await listed(writer)).toHaveLength(1)
    await call(env, `/v2/chats/reminders/${id}`, { method: 'DELETE', token: writer })
    expect(await listed(writer)).toEqual([])
  })
  test('is moved by setting it again, and nobody else can take it over', async () => {
    const id = reminderId()
    await put(writer, id, asked(T0 + MINUTE))
    expect((await put(writer, id, asked(T0 + 60 * MINUTE))).json.at).toBe(T0 + 60 * MINUTE)
    expect((await put(owner, id, asked(T0 + 5 * MINUTE))).status).toBe(409)
    expect((await listed(writer)).map((one) => one.at)).toEqual([T0 + 60 * MINUTE])
  })
  test('is refused for a chat out of reach, for a guest, and when it is not well formed', async () => {
    expect((await put(stranger, reminderId(), asked(T0 + MINUTE))).status).toBe(404)
    const { json } = await call<ShareView>(env, `/v1/spaces/${space}/share/link`, {
      method: 'PUT',
      token: owner,
      body: { role: 'write', mode: 'open' },
    })
    const link = /\/join\/([a-f0-9]+)/.exec(json.link?.url ?? '')?.[1] ?? ''
    const guest = (await call(env, `/v1/join/${link}`, { method: 'POST', body: { name: 'Guest' } })).json.token
    expect((await put(guest, reminderId(), asked(T0 + MINUTE))).status).toBe(403)
    expect((await put(writer, 'short', asked(T0 + MINUTE))).status).toBe(400)
    expect((await put(writer, reminderId(), asked(T0 + MINUTE, { author: 'nobody' }))).status).toBe(400)
    expect((await put(writer, reminderId(), asked(T0 + 500 * 24 * 60 * MINUTE))).status).toBe(400)
  })
  test('is pushed to the Chat app of its setter at its time, once', async () => {
    await put(writer, reminderId(), asked(T0 + 30 * MINUTE))
    expect(await sendChatReminders(env, T0 + 29 * MINUTE)).toBe(0)
    expect(pushed).toEqual([])
    expect(await sendChatReminders(env, T0 + 30 * MINUTE)).toBe(1)
    expect(pushed.map((one) => one.token)).toEqual(['writer-chat'])
    expect(chatPushOf(pushed[0]?.data)).toMatchObject({
      chat,
      space,
      message: 'msg00000001',
      reason: 'reminder',
      title: 'Reminder',
      body: 'Read the draft by Friday',
      from: `user:${ownerId}`,
    })
    expect(await sendChatReminders(env, T0 + 31 * MINUTE)).toBe(0)
    expect(pushed).toHaveLength(1)
    expect((await listed(writer))[0]?.sentAt).toBe(T0 + 30 * MINUTE)
  })
  test('goes nowhere once its setter has lost the chat, and is forgotten a while after it went off', async () => {
    await put(writer, reminderId(), asked(T0 + MINUTE))
    await call(env, `/v1/spaces/${space}/share/members/writer@example.com`, { method: 'DELETE', token: owner })
    expect(await sendChatReminders(env, T0 + MINUTE)).toBe(0)
    expect(pushed).toEqual([])
    vi.setSystemTime(T0 + KEPT_AFTER + 2 * MINUTE)
    await sendChatReminders(env, T0 + KEPT_AFTER + 2 * MINUTE)
    expect(env.db.prepare('select count(*) as n from chat_reminders').get()).toEqual({ n: 0 })
  })
  test('is held to a number a person may have waiting', async () => {
    const add = env.db.prepare(
      `insert into chat_reminders (id, user_id, chat_id, message_id, author, seq, line, at, created_at)
       values (?, (select id from users where email = 'writer@example.com'), ?, 'm', 'user:x', 1, '', ?, 1)`,
    )
    for (let at = 0; at < MOST_REMINDERS; at++) add.run(`seeded${String(at).padStart(4, '0')}`, chat, T0 + MINUTE)
    expect((await put(writer, reminderId(), asked(T0 + MINUTE))).status).toBe(409)
    expect((await put(writer, 'seeded0000', asked(T0 + 2 * MINUTE))).status).toBe(200)
  })
})
