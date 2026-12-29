import type { Message, Who } from '@orden/chats'
import { chatListOf, eventsPageOf, statePageOf } from '@orden/chats/wire'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MOST_BLOCKED, mailReports, sweepReports } from '../src/sync-server-chats/src/chats/safety'
import { reachAs } from '../src/sync-server-chats/src/chats/reach'
import { type ChatSocket, chatLogs, fire, open, id, postOf } from './chat-fakes'
import { google } from './google-fakes'
import { call, chatsOn, mail, signIn, eraseNow, type TestEnv, testEnv, pastGuest } from './harness'
import { connect, hubs } from './hub-fakes'

const T0 = Date.UTC(2026, 10, 27, 12)
describe('blocking and reporting in chats', () => {
  let env: TestEnv
  let logs: ReturnType<typeof chatLogs>
  let running: ReturnType<typeof hubs>
  let phones: Awaited<ReturnType<typeof google>>
  let owner: string
  let writer: string
  let reader: string
  let ids: { owner: string; writer: string; reader: string }
  let space: string
  let chat: string
  let clock = T0
  const tick = (ms: number) => vi.setSystemTime((clock += ms))
  const userId = async (token: string): Promise<string> => (await call(env, '/v1/me', { token })).json.user.id
  const who = (key: keyof typeof ids): Who => `user:${ids[key]}`
  async function says(token: string, event: unknown) {
    const answer = await call(env, `/v2/chats/${chat}/events`, { token, body: { events: [event] } })
    expect(answer.status).toBe(200)
    await logs.of(chat).state.idle()
  }
  async function flushed() {
    tick(2000)
    await fire(logs.of(chat))
  }
  async function listedFor(token: string) {
    await flushed()
    const read = chatListOf((await call(env, '/v2/chats', { token })).json)
    return read?.chats.find((one) => one.id === chat)
  }
  const block = (token: string, blocked: string) =>
    call(env, `/v2/chats/blocks/${encodeURIComponent(blocked)}`, { method: 'PUT', token })
  const unblock = (token: string, blocked: string) =>
    call(env, `/v2/chats/blocks/${encodeURIComponent(blocked)}`, { method: 'DELETE', token })
  const blockedBy = async (token: string): Promise<string[]> =>
    (await call<{ blocked: string[] }>(env, '/v2/chats/blocks', { token })).json.blocked
  async function socketOf(key: keyof typeof ids): Promise<ChatSocket> {
    const person = { id: ids[key], guest: false }
    const reached = await reachAs(env, person, chat)
    if (!reached) throw new Error(`${key} does not reach the chat`)
    return await open(logs.of(chat), { ...person, who: who(key), role: reached.role }, { chat, space }, 0)
  }
  const heardBy = (socket: ChatSocket) =>
    socket.takeOf('events').flatMap((frame) => frame.events.map((one) => [one.kind, one.author]))
  async function eventsFor(token: string) {
    const page = eventsPageOf((await call(env, `/v2/chats/${chat}/events`, { token })).json)
    if (!page) throw new Error('not an events page')
    return page
  }
  async function stateFor(token: string, query = ''): Promise<Message[]> {
    const page = statePageOf((await call(env, `/v2/chats/${chat}/state${query}`, { token })).json)
    if (!page) throw new Error('not a state page')
    return page.messages
  }
  const pokedOf = (key: keyof typeof ids) =>
    running.asked
      .filter((one) => one.id === ids[key] && one.ask === 'chat')
      .map((one) => one.headers.get('x-orden-mention'))
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    clock = T0
    tick(0)
    env = testEnv()
    logs = chatLogs(env)
    env.CHATS = logs.CHATS
    running = hubs(env)
    env.HUB = running.HUB
    phones = await google(env)
    vi.stubGlobal('fetch', phones.send)
    owner = await signIn(env, 'owner@example.com')
    space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Thesis' } })).json.space.id
    await chatsOn(env, owner, space)
    for (const email of ['writer@example.com', 'reader@example.com']) {
      await call(env, `/v1/spaces/${space}/share/invite`, { token: owner, body: { email, role: 'write' } })
    }
    tick(31_000)
    writer = await signIn(env, 'writer@example.com')
    tick(31_000)
    reader = await signIn(env, 'reader@example.com')
    tick(31_000)
    ids = { owner: await userId(owner), writer: await userId(writer), reader: await userId(reader) }
    chat = (await call<{ chat: string }>(env, '/v2/chats', { token: owner, body: { space } })).json.chat
    for (const [token, name] of [
      [owner, 'owner-chat'],
      [writer, 'writer-chat'],
      [reader, 'reader-chat'],
    ] as const) {
      await call(env, '/v2/push/targets', { token, body: { kind: 'fcm', token: name, app: 'chat' } })
    }
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  describe('a block', () => {
    test('is kept for the account, read back on every device, and taken off again', async () => {
      expect((await block(writer, who('owner'))).status).toBe(200)
      expect((await block(writer, who('owner'))).status).toBe(200)
      const second = await signIn(env, 'writer@example.com')
      expect(await blockedBy(second)).toEqual([who('owner')])
      expect(await blockedBy(owner)).toEqual([])
      expect((await unblock(writer, who('owner'))).status).toBe(200)
      expect(await blockedBy(second)).toEqual([])
    })
    test('refuses oneself, a program and what names nobody', async () => {
      for (const one of [who('writer'), 'program:agent', 'somebody', 'here']) {
        expect((await block(writer, one)).status, one).toBe(400)
      }
      expect(await blockedBy(writer)).toEqual([])
    })
    test('is not for a guest, who has no account to keep it', async () => {
      const guest = (await pastGuest(env, space)).token
      expect((await block(guest, who('owner'))).status).toBe(403)
      expect(env.db.prepare('select count(*) as many from chat_blocks').get()).toEqual({ many: 0 })
    })
    test('stops at its limit, however the requests arrive', async () => {
      const add = env.db.prepare('insert into chat_blocks (user_id, blocked, created_at) values (?, ?, 1)')
      for (let at = 0; at < MOST_BLOCKED - 1; at++) add.run(ids.writer, `user:filler-${String(at)}`)
      const answers = await Promise.all([block(writer, who('owner')), block(writer, who('reader'))])
      expect(answers.map((one) => one.status).sort()).toEqual([200, 409])
      expect(await blockedBy(writer)).toHaveLength(MOST_BLOCKED)
    })
    test('goes with the account of either side when it is deleted', async () => {
      await block(writer, who('owner'))
      await block(reader, who('writer'))
      await eraseNow(env, { id: ids.writer, email: 'writer@example.com' })
      expect(env.db.prepare('select user_id, blocked from chat_blocks').all()).toEqual([])
    })
  })
  describe('from somebody blocked', () => {
    beforeEach(async () => {
      await block(writer, who('owner'))
    })
    test('a mention is not pushed, not counted and not poked as one, while everybody else still gets theirs', async () => {
      await says(owner, postOf('Both of you', { mentions: [who('writer'), who('reader')] }))
      expect(phones.tokens()).toEqual(['reader-chat'])
      expect((await listedFor(writer))?.mentions).toBe(0)
      expect(pokedOf('writer')).toEqual([])
      expect(pokedOf('reader')).toEqual(['yes'])
      expect((await listedFor(reader))?.mentions).toBe(1)
    })
    test('a mention of everyone leaves the blocker out too', async () => {
      await says(owner, postOf('All hands', { mentions: ['everyone'] }))
      expect(phones.tokens()).toEqual(['reader-chat'])
      expect((await listedFor(writer))?.mentions).toBe(0)
    })
    test('a reply to the blocker’s message is not pushed and not counted', async () => {
      const first = postOf('Draft is up')
      await says(writer, first)
      phones.pushed.length = 0
      await says(owner, postOf('Reading it', { parent: first.message }))
      expect(phones.tokens()).toEqual([])
      expect((await listedFor(writer))?.mentions).toBe(0)
      await says(reader, postOf('Me too', { parent: first.message }))
      expect(phones.tokens()).toEqual(['writer-chat'])
      expect((await listedFor(writer))?.mentions).toBe(1)
    })
    test('a message that names nobody pokes the others and not the blocker', async () => {
      await says(owner, postOf('Morning'))
      await flushed()
      expect(pokedOf('writer')).toEqual([])
      expect(pokedOf('reader')).toEqual(['no'])
    })
    test('the other way round nothing changes: the blocked person still hears the blocker', async () => {
      await says(writer, postOf('Owner?', { mentions: [who('owner')] }))
      expect(phones.tokens()).toEqual(['owner-chat'])
      expect((await listedFor(owner))?.mentions).toBe(1)
    })
    test('once the block is taken off, the next mention arrives again at once', async () => {
      await says(owner, postOf('Warm', { mentions: [who('writer')] }))
      phones.pushed.length = 0
      await unblock(writer, who('owner'))
      await says(owner, postOf('Wren?', { mentions: [who('writer')] }))
      expect(phones.tokens()).toEqual(['writer-chat'])
      expect((await listedFor(writer))?.mentions).toBe(1)
    })
    test('a block takes hold at once, in a chat that has just been busy', async () => {
      await unblock(writer, who('owner'))
      await says(owner, postOf('Before', { mentions: [who('writer')] }))
      await flushed()
      expect(pokedOf('writer')).toEqual(['yes'])
      running.asked.length = 0
      await block(writer, who('owner'))
      tick(3000)
      await says(owner, postOf('After', { mentions: [who('writer')] }))
      expect((await listedFor(writer))?.mentions).toBe(1)
      expect(pokedOf('writer')).toEqual([])
    })
    test('what they write, change, react and vote does not reach the blocker’s open chat, and reaches the others', async () => {
      const blocker = await socketOf('writer')
      const other = await socketOf('reader')
      blocker.take()
      other.take()
      const mine = postOf('Lunch?', { poll: { question: 'Lunch?', answers: ['Yes', 'No'], several: false } })
      await says(writer, mine)
      const theirs = postOf('Hello')
      await says(owner, theirs)
      await says(owner, { kind: 'edit', id: id(), target: theirs.message, body: 'Hello all' })
      await says(owner, { kind: 'react', id: id(), target: mine.message, emoji: '👍', on: true })
      await says(owner, { kind: 'vote', id: id(), target: mine.message, answers: [0] })
      await says(owner, { kind: 'pin', id: id(), target: mine.message, on: true })
      await says(owner, { kind: 'meta', id: id(), topic: 'Plans' })
      expect(heardBy(blocker)).toEqual([
        ['post', who('writer')],
        ['pin', who('owner')],
        ['meta', who('owner')],
      ])
      expect(heardBy(other).map(([kind]) => kind)).toEqual(['post', 'post', 'edit', 'react', 'vote', 'pin', 'meta'])
    })
    test('a block or unblock reaches an open chat at once', async () => {
      await unblock(writer, who('owner'))
      const blocker = await socketOf('writer')
      await says(owner, postOf('One'))
      await block(writer, who('owner'))
      await says(owner, postOf('Two'))
      await unblock(writer, who('owner'))
      await says(owner, postOf('Three'))
      expect(
        blocker
          .takeOf('events')
          .flatMap((frame) => frame.events.flatMap((one) => (one.kind === 'post' ? [one.body] : []))),
      ).toEqual(['One', 'Three'])
    })
    test('what they wrote is left out of what the blocker catches up on, and the page still says how far it reached', async () => {
      await says(writer, postOf('Mine'))
      await says(owner, postOf('Theirs'))
      await says(reader, postOf('Bystander'))
      await says(owner, postOf('Theirs again'))
      const page = await eventsFor(writer)
      expect(page.events.map((one) => one.author)).toEqual([who('writer'), who('reader')])
      expect(page.upto).toBe(4)
      expect((await eventsFor(reader)).events).toHaveLength(4)
      const late = await socketOf('writer')
      expect(heardBy(late)).toEqual([
        ['post', who('writer')],
        ['post', who('reader')],
      ])
    })
    test('every device hears of a block and of its end, and list, events and copy say whom they leave out (lxorb/orden-issues#2784)', async () => {
      const device = connect(running.of(ids.writer).hub, { device: 'device-laptop', who: ids.writer })
      const said = async (path: string) => (await call(env, `/v2/chats${path}`, { token: writer })).json
      const leftOut = async () => [
        chatListOf(await said(''))?.blocked,
        eventsPageOf(await said(`/${chat}/events`))?.hides,
        statePageOf(await said(`/${chat}/state`))?.hides,
      ]
      const theirs = [who('owner')]
      expect(await leftOut()).toEqual([theirs, theirs, theirs])
      await unblock(writer, who('owner'))
      expect(await leftOut()).toEqual([[], [], []])
      await block(writer, who('owner'))
      expect(await leftOut()).toEqual([theirs, theirs, theirs])
      expect(device.take()).toEqual([
        { t: 'chats', space: '' },
        { t: 'chats', space: '' },
      ])
    })
    test('a page is full of what the blocker may see, so an app of v0.23.4, which stops at an empty one, reads to the end (lxorb/orden-issues#2628)', async () => {
      for (const [token, body] of [
        ...Array.from({ length: 3 }, () => [owner, 'Theirs']),
        [reader, 'One'],
        ...Array.from({ length: 3 }, () => [owner, 'Theirs']),
        [reader, 'Two'],
        [reader, 'Three'],
        [owner, 'Theirs'],
      ] as [string, string][]) {
        tick(2000)
        await says(token, postOf(body))
      }
      const read: unknown[] = []
      for (let seq = 0; ;) {
        const asked = await call(env, `/v2/chats/${chat}/events?limit=2&after=${String(seq)}`, { token: writer })
        const page = eventsPageOf(asked.json)
        read.push(...(page?.events ?? []).map((one) => one.kind === 'post' && one.body))
        seq = page?.events.at(-1)?.seq ?? seq
        if (!page?.more || !page.events.length) break
      }
      expect(read).toEqual(['One', 'Two', 'Three'])
    })
    test('the blocker’s copy of a chat has none of their messages, reactions or votes, and counts no reply of theirs', async () => {
      const mine = postOf('Thoughts?', { poll: { question: 'Go?', answers: ['Yes', 'No'], several: false } })
      await says(writer, mine)
      await says(owner, postOf('Theirs'))
      await says(owner, postOf('Their reply', { parent: mine.message }))
      tick(5000)
      const replied = Date.now()
      await says(reader, postOf('A reply', { parent: mine.message }))
      tick(5000)
      await says(owner, postOf('Their last reply', { parent: mine.message }))
      await says(owner, { kind: 'react', id: id(), target: mine.message, emoji: '👍', on: true })
      await says(owner, { kind: 'vote', id: id(), target: mine.message, answers: [0] })
      const gone = postOf('Taken back')
      await says(writer, gone)
      await says(owner, postOf('Only theirs', { parent: gone.message }))
      await says(writer, { kind: 'delete', id: id(), target: gone.message })
      const seen = await stateFor(writer)
      expect(seen.map((one) => one.body)).toEqual(['A reply', 'Thoughts?'])
      const top = seen.find((one) => one.id === mine.message)
      expect([top?.replies, top?.lastReplyAt, top?.reactions, top?.poll?.votes]).toEqual([1, replied, {}, {}])
      expect((await stateFor(writer, `?parent=${mine.message}`)).map((one) => one.body)).toEqual(['A reply'])
      const whole = await stateFor(reader)
      expect(whole.find((one) => one.id === mine.message)?.replies).toBe(3)
      expect(whole.find((one) => one.id === gone.message)?.deleted).toBe(true)
    })
    test('the blocker’s search does not find what they wrote', async () => {
      await says(owner, postOf('tonight then'))
      await says(reader, postOf('tonight works'))
      const find = async (token: string) =>
        (
          await call<{ hits: { body: string }[] }>(env, `/v2/chats/${chat}/search`, { token, body: { q: 'tonight' } })
        ).json.hits.map((one) => one.body)
      expect(await find(writer)).toEqual(['tonight works'])
      expect((await find(reader)).sort()).toEqual(['tonight then', 'tonight works'])
    })
  })
  describe('a report', () => {
    const report = (token: string, body: unknown, where = chat) =>
      call<{ id: string; error?: string }>(env, `/v2/chats/${where}/reports`, { token, body })
    const rows = () =>
      env.db
        .prepare('select reporter, chat_id, space_id, message_id, reported, reason, body, mailed_at from chat_reports')
        .all() as Record<string, unknown>[]
    test('of a message keeps who wrote it and what it said, and is mailed by ids, with no word or address', async () => {
      env.CHAT_REPORTS_TO = 'reports@example.com'
      const bad = postOf('Something unkind')
      await says(owner, bad)
      let answer: Awaited<ReturnType<typeof report>> | undefined
      const sent = await mail(async () => {
        answer = await report(writer, { message: bad.message, reason: 'Harassment' })
      })
      expect(answer?.status).toBe(201)
      expect(rows()).toEqual([
        {
          reporter: ids.writer,
          chat_id: chat,
          space_id: space,
          message_id: bad.message,
          reported: who('owner'),
          reason: 'Harassment',
          body: 'Something unkind',
          mailed_at: Date.now(),
        },
      ])
      expect(sent).toContain('[mail] reports@example.com - A chat report on Orden')
      expect(sent).toContain(`Reporter: account ${ids.writer}`)
      expect(sent).toContain(`Message: ${bad.message}`)
      expect(sent).toContain(`Open it with: node scripts/sync-flip.mjs report ${answer?.json.id ?? 'none'} --sign-in`)
      expect(sent).not.toContain('Something unkind')
      expect(sent).not.toContain('Harassment')
      expect(sent).not.toContain('writer@example.com')
      expect(sent).not.toContain('owner@example.com')
    })
    test('is opened by its id for the admin alone, with whether the message is still there', async () => {
      const bad = postOf('Something unkind')
      const writtenAt = Date.now()
      await says(owner, bad)
      tick(5000)
      const { id: made } = (await report(writer, { message: bad.message, reason: 'Harassment' })).json
      const opened = (token: string, which = made) => call(env, `/v2/admin/chat-reports/${which}`, { token })
      expect((await opened(reader)).status).toBe(404)
      env.db.prepare("update online_service set value = ? where key = 'admin'").run(ids.reader)
      const said = {
        said: 'Something unkind',
        reason: 'Harassment',
        reported: who('owner'),
        email: 'owner@example.com',
      }
      const at = { writtenAt, reportedAt: Date.now(), mailedAt: null }
      expect((await opened(reader)).json).toMatchObject({
        id: made,
        reporter: ids.writer,
        ...said,
        ...at,
        deleted: false,
      })
      await says(owner, { kind: 'delete', id: id(), target: bad.message })
      expect((await opened(reader)).json).toMatchObject({ ...said, writtenAt, deleted: true })
      expect((await opened(reader, 'none')).status).toBe(404)
      expect((await opened(writer)).status).toBe(404)
    })
    test('of a person needs no message', async () => {
      expect((await report(writer, { who: who('owner'), reason: 'Spam' })).status).toBe(201)
      expect(rows().map((one) => [one.message_id, one.reported, one.body])).toEqual([[null, who('owner'), '']])
    })
    test('with nowhere to mail it is kept and not mailed', async () => {
      const sent = await mail(async () => {
        expect((await report(writer, { who: who('owner'), reason: 'Spam' })).status).toBe(201)
      })
      expect(sent).not.toContain('[mail]')
      expect(rows().map((one) => one.mailed_at)).toEqual([null])
    })
    test('made right after another waits for the next mail, which carries both', async () => {
      env.CHAT_REPORTS_TO = 'reports@example.com'
      const first = await mail(() => report(writer, { who: who('owner'), reason: 'One' }))
      const second = await mail(() => report(reader, { who: who('owner'), reason: 'Two' }))
      expect(first).toContain(`Reporter: account ${ids.writer}`)
      expect(second).not.toContain('[mail]')
      expect(rows().map((one) => one.mailed_at === null)).toEqual([false, true])
      tick(31_000)
      const later = await mail(() => mailReports(env))
      expect(later).toContain(`Reporter: account ${ids.reader}`)
      expect(later).not.toContain(`Reporter: account ${ids.writer}`)
      expect(rows().every((one) => one.mailed_at !== null)).toBe(true)
    })
    test('is refused for a chat the reporter does not reach, as if there were none', async () => {
      const stranger = await signIn(env, 'stranger@example.com')
      const answer = await report(stranger, { who: who('owner'), reason: 'Spam' })
      expect([answer.status, answer.json.error]).toEqual([404, 'no such chat'])
      expect((await report(writer, { who: who('owner') }, 'c_00000000000000000000000000000000')).status).toBe(404)
      expect(rows()).toEqual([])
    })
    test('is refused for a message the chat does not hold, somebody not in it, oneself, or nothing named', async () => {
      const stranger = await signIn(env, 'stranger@example.com')
      const mine = postOf('Mine')
      await says(writer, mine)
      expect((await report(writer, { message: 'msg-none', reason: '' })).status).toBe(404)
      expect((await report(writer, { who: `user:${await userId(stranger)}` })).status).toBe(404)
      expect((await report(writer, { who: who('writer') })).status).toBe(400)
      expect((await report(writer, { message: mine.message })).status).toBe(400)
      expect((await report(writer, { reason: 'Nobody' })).status).toBe(400)
      expect((await report(writer, { who: who('owner'), reason: 'x'.repeat(1001) })).status).toBe(400)
      expect(rows()).toEqual([])
    })
    test('keeps at most a thousand characters of the message', async () => {
      const long = postOf('y'.repeat(3000))
      await says(owner, long)
      await report(writer, { message: long.message })
      expect(rows().map((one) => (one.body as string).length)).toEqual([1000])
    })
    test('stops after twenty in an hour from one account', async () => {
      const answers = []
      for (let at = 0; at < 21; at++) answers.push((await report(writer, { who: who('owner') })).status)
      expect(answers.filter((one) => one === 201)).toHaveLength(20)
      expect(answers.at(-1)).toBe(429)
    })
    test('outlives the account of either side: it no longer says who made it, and still says whom it was about', async () => {
      await report(writer, { who: who('owner'), reason: 'Made by the one leaving' })
      await report(reader, { who: who('writer'), reason: 'About the one leaving' })
      await eraseNow(env, { id: ids.writer, email: 'writer@example.com' })
      expect(rows().map((one) => [one.reporter, one.reported, one.reason])).toEqual([
        ['', who('owner'), 'Made by the one leaving'],
        [ids.reader, who('writer'), 'About the one leaving'],
      ])
      env.CHAT_REPORTS_TO = 'reports@example.com'
      const sent = await mail(() => mailReports(env))
      expect(sent).toContain('Reporter: an account since deleted')
      expect(sent).not.toContain('writer@example.com')
    })
    test('is dropped a year after it was made, mailed or not', async () => {
      await report(writer, { who: who('owner'), reason: 'Never mailed' })
      const year = 365 * 24 * 60 * 60 * 1000
      const made = Date.now()
      tick(60_000)
      env.CHAT_REPORTS_TO = 'reports@example.com'
      await mail(() => report(reader, { who: who('owner'), reason: 'Mailed later' }))
      env.db.exec("update chat_reports set mailed_at = null where reason = 'Never mailed'")
      expect(await sweepReports(env, made + year - 1)).toBe(0)
      expect(await sweepReports(env, made + year + 1)).toBe(1)
      expect(rows().map((one) => one.reason)).toEqual(['Mailed later'])
      expect(await sweepReports(env, made + year + 60_001)).toBe(1)
      expect(rows()).toEqual([])
    })
  })
})
