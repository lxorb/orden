import { chatPushOf } from '@orden/chats/push'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { KEPT_AFTER, MOST_REMINDERS, sendChatReminders } from '../src/sync-server-chats/src/chats/reminders'
import { chatLogs } from './chat-fakes'
import { google, type Pushed } from './google-fakes'
import { call, chatsOn, signIn, type TestEnv, testEnv, pastGuest } from './harness'
import { hubs } from './hub-fakes'

const T0 = Date.UTC(2026, 10, 30, 12)
const MINUTE = 60_000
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
  let running: ReturnType<typeof hubs>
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
    const logs = chatLogs(env)
    env.CHATS = logs.CHATS
    running = hubs(env)
    env.HUB = running.HUB
    const phones = await google(env)
    pushed = phones.pushed
    vi.stubGlobal('fetch', phones.send)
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
  test('is kept for its setter alone, whose devices hear of every change, and listed until cancelled', async () => {
    const id = reminderId()
    const told = running.asked
    told.length = 0
    const set = await put(writer, id, asked(T0 + 30 * MINUTE))
    expect(set.status).toBe(200)
    expect(told.map((one) => one.ask)).toEqual(['chats'])
    expect(await listed(writer)).toEqual([
      expect.objectContaining({ id, chat, message: 'msg00000001', at: T0 + 30 * MINUTE, sentAt: null }),
    ])
    expect(await listed(owner)).toEqual([])
    await call(env, `/v2/chats/reminders/${id}`, { method: 'DELETE', token: owner })
    expect(await listed(writer)).toHaveLength(1)
    await call(env, `/v2/chats/reminders/${id}`, { method: 'DELETE', token: writer })
    expect(await listed(writer)).toEqual([])
    expect(told.at(-1)).toMatchObject({ ask: 'chats', id: told[0]?.id })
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
    const guest = (await pastGuest(env, space)).token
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
      to: (await call(env, '/v1/me', { token: writer })).json.user.id,
    })
    expect(await sendChatReminders(env, T0 + 31 * MINUTE)).toBe(0)
    expect(pushed).toHaveLength(1)
    expect((await listed(writer))[0]?.sentAt).toBe(T0 + 30 * MINUTE)
  })
  test('is pushed later when the server stops between taking it up and pushing it', async () => {
    await put(writer, reminderId(), asked(T0 + MINUTE))
    const prepare = env.DB.prepare.bind(env.DB)
    env.DB.prepare = (sql) => {
      if (sql.includes('from push_targets')) throw new Error('stopped')
      return prepare(sql)
    }
    await expect(sendChatReminders(env, T0 + MINUTE)).rejects.toThrow('stopped')
    env.DB.prepare = prepare
    expect(await sendChatReminders(env, T0 + 2 * MINUTE)).toBe(0)
    expect(await sendChatReminders(env, T0 + 6 * MINUTE)).toBe(1)
    expect(pushed).toHaveLength(1)
  })
  describe('whose push was answered', () => {
    async function answering(...answers: (number | null)[]) {
      for (let one = 1; one < answers.length; one++) {
        await call(env, '/v2/push/targets', { token: writer, body: { kind: 'fcm', token: `more-${one}`, app: 'chat' } })
      }
      await put(writer, reminderId(), asked(T0 + MINUTE))
      let pushes = 0
      const send = ((url: string) => {
        if (url.includes('oauth2')) return Promise.resolve(Response.json({ access_token: 'access', expires_in: 3600 }))
        const status = answers[pushes++ % answers.length] ?? null
        return status === null ? Promise.reject(new Error('reset')) : Promise.resolve(new Response('no', { status }))
      }) as typeof fetch
      return async (minute: number) => {
        await sendChatReminders(env, T0 + minute * MINUTE, send)
        return pushes
      }
    }
    test.each([
      ['with too many requests', [429], true],
      ['as unavailable', [503], true],
      ['not at all', [null], true],
      ['with an error it may have taken the message before', [500], false],
      ['by a gateway that may have got it there', [502], false],
      ['with a refusal of the sender', [403], false],
      ['as taken on one of two devices', [200, 503], false],
      ['as unavailable beside one that may have taken it', [500, 503], false],
    ])('%s is tried again only where nobody took it', async (_, answers, again) => {
      const pushesAt = await answering(...answers)
      expect(await pushesAt(1)).toBe(answers.length)
      expect(await pushesAt(5)).toBe(answers.length)
      expect(await pushesAt(6)).toBe(answers.length + (again ? 1 : 0))
    })
    test('as unavailable is given up after four tries', async () => {
      const pushesAt = await answering(503)
      let pushes = 0
      for (let minute = 1; minute <= 180; minute++) pushes = await pushesAt(minute)
      expect(pushes).toBe(4)
    })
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
