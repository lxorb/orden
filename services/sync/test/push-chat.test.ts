import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { reachAs } from '../src/sync-server-chats/src/chats/reach'
import { chatLogs, hangUp, id, open, postOf } from './chat-fakes'
import { google, type Pushed } from './google-fakes'
import { call, chatsOn, signIn, type TestEnv, testEnv, pastGuest } from './harness'
import { computer, hangUp as unplug, hubs, send } from './hub-fakes'

const T0 = Date.UTC(2026, 10, 27, 12)
let step = 0
const later = () => vi.setSystemTime(T0 + ++step * 31_000)
describe('a chat push', () => {
  let env: TestEnv
  let logs: ReturnType<typeof chatLogs>
  let running: ReturnType<typeof hubs>
  let pushed: Pushed[]
  let owner: string
  let writer: string
  let reader: string
  let ids: { owner: string; writer: string; reader: string }
  let space: string
  let chat: string
  const userId = async (token: string): Promise<string> => (await call(env, '/v1/me', { token })).json.user.id
  async function register(token: string, name: string, app?: string) {
    const answer = await call<{ id: string }>(env, '/v2/push/targets', {
      token,
      body: { kind: 'fcm', token: name, ...(app ? { app } : {}) },
    })
    expect(answer.status).toBe(200)
    return answer.json.id
  }
  async function says(token: string, event: unknown, where = chat) {
    const answer = await call(env, `/v2/chats/${where}/events`, { token, body: { events: [event] } })
    expect(answer.status).toBe(200)
    await logs.of(where).state.idle()
    return pushed.splice(0, pushed.length)
  }
  async function shared(name: string, ...emails: string[]) {
    const made: string = (await call(env, '/v1/spaces', { token: owner, body: { name } })).json.space.id
    await chatsOn(env, owner, made)
    for (const email of emails) {
      await call(env, `/v1/spaces/${made}/share/invite`, { token: owner, body: { email, role: 'write' } })
    }
    return made
  }
  const chatIn = async (where: string): Promise<string> =>
    (await call<{ chat: string }>(env, '/v2/chats', { token: owner, body: { space: where } })).json.chat
  async function opens(platform: string) {
    const person = { id: ids.writer, guest: false }
    const reached = await reachAs(env, person, chat)
    return await open(
      logs.of(chat),
      { ...person, who: `user:${ids.writer}`, role: reached?.role ?? 'read', device: `device-${platform}` },
      { chat, space },
    )
  }
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    step = 0
    later()
    env = testEnv()
    logs = chatLogs(env)
    env.CHATS = logs.CHATS
    running = hubs(env)
    env.HUB = running.HUB
    const phones = await google(env)
    pushed = phones.pushed
    vi.stubGlobal('fetch', phones.send)
    owner = await signIn(env, 'owner@example.com')
    space = await shared('Thesis', 'writer@example.com', 'reader@example.com')
    later()
    writer = await signIn(env, 'writer@example.com')
    later()
    reader = await signIn(env, 'reader@example.com')
    later()
    ids = { owner: await userId(owner), writer: await userId(writer), reader: await userId(reader) }
    chat = await chatIn(space)
    await register(writer, 'writer-chat', 'chat')
    await register(writer, 'writer-orden')
    await register(reader, 'reader-chat', 'chat')
    await register(owner, 'owner-chat', 'chat')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  describe('for a mention', () => {
    test('goes to the Chat app of the person named and to nothing else', async () => {
      const event = postOf('Lunch, Wren?', { mentions: [`user:${ids.writer}`] })
      const got = await says(owner, event)
      expect(got.map((one) => one.token)).toEqual(['writer-chat'])
      const read = got[0]?.data
      expect(read).toMatchObject({
        kind: 'chat',
        v: '1',
        chat,
        space,
        seq: expect.stringMatching(/^\d+$/),
        at: expect.stringMatching(/^\d+$/),
        message: event.message,
        id: event.message,
        from: `user:${ids.owner}`,
        reason: 'mention',
        body: 'Lunch, Wren?',
        text: 'yes',
        to: ids.writer,
      })
    })
    test('of everyone goes to every other member', async () => {
      const got = await says(owner, postOf('All hands', { mentions: ['everyone'] }))
      expect(got.map((one) => one.token).sort()).toEqual(['reader-chat', 'writer-chat'])
    })
    test('never goes to its own author', async () => {
      expect(await says(owner, postOf('Note to self', { mentions: [`user:${ids.owner}`] }))).toEqual([])
    })
    test('does not go to somebody who has the chat open on a phone in use', async () => {
      const phone = await computer(env, running, 'writer@example.com', 'android', 'android')
      const socket = await opens('android')
      const event = () => postOf('Here?', { mentions: [`user:${ids.writer}`] })
      expect(await says(owner, event())).toEqual([])
      const { hub } = running.of(ids.writer)
      await send(hub, phone.socket, { t: 'idle' })
      expect(await says(owner, event())).toHaveLength(1)
      await send(hub, phone.socket, { t: 'active' })
      expect(await says(owner, event())).toEqual([])
      await hangUp(logs.of(chat), socket)
      expect((await says(owner, event())).map((one) => one.token)).toEqual(['writer-chat'])
    })
    test('says so when the message has no text', async () => {
      const got = await says(
        owner,
        postOf('', {
          mentions: [`user:${ids.writer}`],
          poll: { question: 'When?', answers: ['Mon', 'Tue'], several: false },
        }),
      )
      expect(got.map((one) => [one.data.text, one.data.body])).toEqual([['no', '']])
    })
  })
  describe('for a reply', () => {
    test('goes to the author of the message answered', async () => {
      const first = postOf('Draft is up')
      expect(await says(writer, first)).toEqual([])
      const got = await says(owner, postOf('Reading it now', { parent: first.message }))
      expect(got.map((one) => [one.token, one.data.reason])).toEqual([['writer-chat', 'reply']])
    })
    test('names the thread it was written in, and a message of the chat names none (lxorb/orden-issues#2198)', async () => {
      const first = postOf('Draft is up', { mentions: [`user:${ids.writer}`] })
      expect((await says(owner, first))[0]?.data.parent).toBeUndefined()
      const got = await says(
        owner,
        postOf('Reading it now', { parent: first.message, mentions: [`user:${ids.writer}`] }),
      )
      expect(got[0]?.data.parent).toBe(first.message)
    })
  })
  describe('for a message that names nobody', () => {
    test('is not sent in a chat of more than two', async () => {
      expect(await says(owner, postOf('Morning'))).toEqual([])
    })
    test('is sent to the other of two, as a direct message', async () => {
      const pair = await shared('Pair', 'writer@example.com')
      const direct = await chatIn(pair)
      const got = await says(owner, postOf('Just us'), direct)
      expect(got.map((one) => [one.token, one.data.reason])).toEqual([['writer-chat', 'direct']])
    })
    test('is sent to somebody who asked for every message of the chat', async () => {
      await call(env, `/v2/chats/${chat}/me`, { method: 'PUT', token: reader, body: { notify: 'all' } })
      const got = await says(owner, postOf('Morning'))
      expect(got.map((one) => [one.token, one.data.reason])).toEqual([['reader-chat', 'all']])
    })
  })
  describe('to somebody who hushed the chat', () => {
    const mention = () => postOf('Wren?', { mentions: [`user:${ids.writer}`] })
    test('is not sent while it is muted, and is again once the mute has run out', async () => {
      const until = Date.now() + 3_600_000
      await call(env, `/v2/chats/${chat}/me`, { method: 'PUT', token: writer, body: { mutedUntil: until } })
      expect(await says(owner, mention())).toEqual([])
      vi.setSystemTime(until + 1)
      expect((await says(owner, mention())).map((one) => one.token)).toEqual(['writer-chat'])
    })
    test('is not sent while they are on Do not disturb, on any device, and is again once they leave it', async () => {
      const set = (availability: string) =>
        call(env, '/v2/me/profile', { method: 'PUT', token: writer, body: { availability } })
      await set('dnd')
      expect(await says(owner, mention())).toEqual([])
      await set('away')
      expect((await says(owner, mention())).map((one) => one.token)).toEqual(['writer-chat'])
    })
    test('is not sent when they asked for nothing from it', async () => {
      await call(env, `/v2/chats/${chat}/me`, { method: 'PUT', token: writer, body: { notify: 'nothing' } })
      expect(await says(owner, mention())).toEqual([])
    })
    test('a direct message is not sent when they asked for mentions only', async () => {
      const pair = await shared('Pair', 'writer@example.com')
      const direct = await chatIn(pair)
      await call(env, `/v2/chats/${direct}/me`, { method: 'PUT', token: writer, body: { notify: 'mentions' } })
      expect(await says(owner, postOf('Just us'), direct)).toEqual([])
      expect((await says(owner, mention(), direct)).map((one) => one.data.reason)).toEqual(['mention'])
    })
  })
  describe('to somebody at their computer', () => {
    const mention = (words: string) => postOf(words, { mentions: [`user:${ids.writer}`] })
    async function at(platform: string) {
      const { socket } = await computer(env, running, 'writer@example.com', platform, platform)
      return { ...running.of(ids.writer), socket }
    }
    async function after(seconds: number) {
      const { hub, state } = running.of(ids.writer)
      const until = Date.now() + seconds * 1000
      while (state.alarm !== null && state.alarm <= until) {
        vi.setSystemTime(Math.max(state.alarm, Date.now()))
        state.alarm = null
        await hub.alarm()
      }
      vi.setSystemTime(until)
      return pushed.splice(0, pushed.length).map((one) => one.data.body)
    }
    test('waits until it is left alone, and then only the last message of the chat goes', async () => {
      const { hub, socket } = await at('windows')
      expect(await says(owner, mention('First'))).toEqual([])
      expect(await says(owner, mention('Second'))).toEqual([])
      expect(await after(60)).toEqual([])
      await send(hub, socket, { t: 'idle' })
      expect(await after(1)).toEqual(['Second'])
      expect((await says(owner, mention('Third'))).map((one) => one.data.body)).toEqual(['Third'])
    })
    test('is the last one that is still there and theirs to hear of, never one that went before', async () => {
      const takesBack = ({ message }: { message: string }) => says(owner, { kind: 'delete', id: id(), target: message })
      expect(await says(owner, mention('Went before'))).toHaveLength(1)
      const { hub, socket } = await at('windows')
      const [first, second] = [mention('First'), mention('Second')]
      for (const event of [first, second, postOf('Names nobody')]) await says(owner, event)
      await takesBack(second)
      await send(hub, socket, { t: 'idle' })
      expect(await after(1)).toEqual(['First'])
      await send(hub, socket, { t: 'active' })
      const third = mention('Third')
      await says(owner, third)
      await takesBack(third)
      await send(hub, socket, { t: 'idle' })
      expect(await after(1)).toEqual([])
    })
    test('goes though the chat is open there, once it is left alone or when it was already', async () => {
      const { hub, socket } = await at('windows')
      await opens('windows')
      expect(await says(owner, mention('In use'))).toEqual([])
      await send(hub, socket, { t: 'idle' })
      expect(await after(1)).toEqual(['In use'])
      expect((await says(owner, mention('Left alone'))).map((one) => one.data.body)).toEqual(['Left alone'])
    })
    test('waits for the computer used last, whichever goes away last', async () => {
      const silent = await at('linux')
      vi.setSystemTime(Date.now() + 30_000)
      const { hub, state, socket } = await at('windows')
      await send(hub, socket, { t: 'closed' })
      await unplug(hub, state, silent.socket)
      expect(await says(owner, mention('Two'))).toEqual([])
      expect(await after(119)).toEqual([])
      expect(await after(2)).toEqual(['Two'])
    })
    test('does not go once it was read there', async () => {
      const { hub, socket } = await at('macos')
      await says(owner, mention('Read this'))
      await call(env, `/v2/chats/${chat}/read`, { token: writer, body: { seq: 1000 } })
      await send(hub, socket, { t: 'idle' })
      expect(await after(1)).toEqual([])
    })
    test('goes two minutes after the computer was last heard from, and is tried again when the chat does not answer', async () => {
      const { hub, state, socket } = await at('linux')
      await unplug(hub, state, socket)
      expect(await says(owner, mention('Still there?'))).toEqual([])
      expect(await after(80)).toEqual([])
      vi.spyOn(logs.CHATS, 'get').mockImplementation(() => {
        throw new Error('away')
      })
      expect(await after(30)).toEqual([])
      vi.restoreAllMocks()
      expect(await after(60)).toEqual(['Still there?'])
    })
    test('goes at once when only a phone or a browser is in use', async () => {
      await at('android')
      await at('web')
      expect(await says(owner, mention('Now'))).toHaveLength(1)
    })
  })
  describe('and the targets of the account', () => {
    const mention = () => postOf('Wren?', { mentions: [`user:${ids.writer}`] })
    test('a target registered before targets named their app is the full Orden, and gets no chat push', async () => {
      env.db.exec("delete from push_targets where token = 'writer-chat'")
      expect(
        env.db.prepare("select app from push_targets where token = 'writer-orden'").get() as { app: string },
      ).toEqual({ app: 'orden' })
      expect(await says(owner, mention())).toEqual([])
    })
    test('a token that rotates replaces the old one once the phone takes the old one off', async () => {
      const old = await register(writer, 'writer-chat', 'chat')
      await call(env, `/v2/push/targets/${old}`, { method: 'DELETE', token: writer })
      await register(writer, 'writer-chat-2', 'chat')
      expect((await says(owner, mention())).map((one) => one.token)).toEqual(['writer-chat-2'])
    })
    test('a token registered again under another app moves to it', async () => {
      await register(writer, 'writer-orden', 'chat')
      expect((await says(owner, mention())).map((one) => one.token).sort()).toEqual(['writer-chat', 'writer-orden'])
    })
    test('signing out takes the target off', async () => {
      await call(env, '/v1/auth/signout', { method: 'POST', token: writer })
      expect(await says(owner, mention())).toEqual([])
    })
    test('an app the server does not know is refused', async () => {
      const answer = await call(env, '/v2/push/targets', {
        token: writer,
        body: { kind: 'fcm', token: 't', app: 'pass' },
      })
      expect(answer.status).toBe(400)
    })
    test('a guest has no target: the table takes none', async () => {
      const guest = (await pastGuest(env, space)).id
      const add = env.db.prepare(
        `insert into push_targets (id, user_id, kind, token, created_at, app)
         values ('g1', ?, 'fcm', 'guest-chat', 1, 'chat')`,
      )
      expect(() => add.run(guest)).toThrow(/FOREIGN KEY/)
      const got = await says(owner, postOf('Hello', { mentions: [`guest:${guest}`, 'everyone'] }))
      expect(got.map((one) => one.token).sort()).toEqual(['reader-chat', 'writer-chat'])
    })
    test('with no push service configured nothing is asked of anybody', async () => {
      delete env.FCM_SERVICE_ACCOUNT
      expect(await says(owner, mention())).toEqual([])
    })
  })
})
