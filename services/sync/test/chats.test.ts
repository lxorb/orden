import { chatText } from '@orden/chats'
import { MOST_BEHIND } from '@orden/chats/limits'
import { chatListOf, eventsPageOf, resultsOf, statePageOf } from '@orden/chats/wire'
import { subprotocol } from '@orden/rooms'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { reachAs, reaching } from '../src/sync-server-chats/src/chats/reach'
import { sha256 } from '../src/sync-server/src/crypto'
import { sweepChats } from '../src/sync-server-chats/src/chats/sweep'
import { GRACE, NIGHTLY, sweepUnused } from '../src/sync-server-engine/src/unused'
import { sweepLeftovers } from '../src/sync-server-engine/src/leftovers'
import { chatLogs, type ChatSocket, fire, hangUp, open, say } from './chat-fakes'
import { call, chatsOn, type ShareView, signIn, stored, type TestEnv, testEnv, pastGuest } from './harness'
import { connect, hubs } from './hub-fakes'
import { doorway } from './room'

const T0 = Date.UTC(2026, 9, 7, 12)
const at = (ms: number) => vi.setSystemTime(T0 + ms)
interface People {
  owner: string
  writer: string
  reader: string
  linkWriter: string
  linkReader: string
  stranger: string
}
async function linked(env: TestEnv, owner: string, spaceId: string, role: 'write' | 'read') {
  const { json } = await call<ShareView>(env, `/v1/spaces/${spaceId}/share/link`, {
    method: 'PUT',
    token: owner,
    body: { role, mode: 'open' },
  })
  const link = /\/join\/([a-f0-9]+)/.exec(json.link?.url ?? '')?.[1] ?? ''
  const token = await signIn(env, `link${role}@example.com`)
  await call(env, `/v1/join/${link}`, { method: 'POST', token })
  return token
}
let counter = 0
const id = (prefix = 'ev') => `${prefix}${String(++counter).padStart(8, '0')}`
function postOf(body: string, extra: Record<string, unknown> = {}) {
  return { kind: 'post', id: id(), message: id('msg'), body, ...extra }
}
describe('chats', () => {
  let env: TestEnv
  let logs: ReturnType<typeof chatLogs>
  let running: ReturnType<typeof hubs>
  let people: People
  let ids: Record<keyof People, string>
  let spaceId: string
  async function userId(token: string): Promise<string> {
    return (await call(env, '/v1/me', { token })).json.user.id
  }
  async function makeChat(token = people.owner, space = spaceId) {
    return await call<{ v: number; chat: string; error: string }>(env, '/v2/chats', {
      token,
      body: { space },
    })
  }
  async function chatOfOwner(): Promise<string> {
    return (await makeChat()).json.chat
  }
  async function send(token: string, chat: string, ...events: unknown[]) {
    const answer = await call(env, `/v2/chats/${chat}/events`, { token, body: { events } })
    return { status: answer.status, results: resultsOf(answer.json)?.results ?? [] }
  }
  async function list(token: string) {
    const { json } = await call(env, '/v2/chats', { token })
    const read = chatListOf(json)
    if (!read) throw new Error(`not a chat list: ${JSON.stringify(json)}`)
    return read.chats.map((one, at) => ({
      ...one,
      role: (json as unknown as { chats: { role: string }[] }).chats[at]?.role,
    }))
  }
  async function state(token: string, chat: string) {
    const { json } = await call(env, `/v2/chats/${chat}/state`, { token })
    const page = statePageOf(json)
    if (!page) throw new Error(`not a state page: ${JSON.stringify(json)}`)
    return page
  }
  async function events(token: string, chat: string, query = '') {
    const { json } = await call(env, `/v2/chats/${chat}/events${query}`, { token })
    const page = eventsPageOf(json)
    if (!page) throw new Error(`not an events page: ${JSON.stringify(json)}`)
    return page
  }
  async function socketOf(who: keyof People, chat: string, since?: number, login?: string): Promise<ChatSocket> {
    const person = { id: ids[who], guest: false }
    const reached = await reachAs(env, person, chat)
    if (!reached) throw new Error(`${who} does not reach ${chat}`)
    return await open(
      logs.of(chat),
      {
        ...person,
        who: `user:${person.id}`,
        role: reached.role,
        device: `device-${who}`,
      },
      { chat, space: reached.space },
      since,
      login,
    )
  }
  async function chatFile(path: string, content: string, space = spaceId): Promise<string> {
    const made = await call(env, `/v1/spaces/${space}/notes`, {
      token: people.owner,
      body: { path, content },
    })
    if (made.status !== 201) throw new Error(made.text)
    return made.json.note.id
  }
  async function pointerGuest(chat: string): Promise<{ token: string; id: string; file: string }> {
    const file = await chatFile(`${chat}.chat`, chatText({ v: 1, chat }))
    const { json } = await call<ShareView>(env, `/v1/spaces/${spaceId}/share/link?item=${file}`, {
      method: 'PUT',
      token: people.owner,
      body: { role: 'write', mode: 'open' },
    })
    const link = /\/join\/([a-f0-9]+)/.exec(json.link?.url ?? '')?.[1] ?? ''
    const walked = await call(env, `/v1/join/${link}`, { method: 'POST', body: { name: 'Ada' } })
    return { token: walked.json.token, id: walked.json.guest.id, file }
  }
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    at(0)
    env = testEnv()
    logs = chatLogs(env)
    env.CHATS = logs.CHATS
    running = hubs(env)
    env.HUB = running.HUB
    const owner = await signIn(env, 'owner@example.com')
    spaceId = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Thesis' } })).json.space.id
    await chatsOn(env, owner, spaceId)
    const tokens: Partial<People> = { owner }
    for (const [role, key, step] of [
      ['write', 'writer', 1],
      ['read', 'reader', 2],
    ] as const) {
      const email = `${key}@example.com`
      await call(env, `/v1/spaces/${spaceId}/share/invite`, { token: owner, body: { email, role } })
      at(31_000 * step)
      tokens[key] = await signIn(env, email)
    }
    at(93_000)
    const linkWriter = await linked(env, owner, spaceId, 'write')
    const linkReader = await linked(env, owner, spaceId, 'read')
    at(124_000)
    const stranger = await signIn(env, 'stranger@example.com')
    people = {
      owner,
      writer: tokens.writer ?? '',
      reader: tokens.reader ?? '',
      linkWriter,
      linkReader,
      stranger,
    }
    ids = {
      owner: await userId(owner),
      writer: await userId(people.writer),
      reader: await userId(people.reader),
      linkWriter: await userId(linkWriter),
      linkReader: await userId(linkReader),
      stranger: await userId(stranger),
    }
    at(200_000)
  })
  afterEach(() => {
    vi.useRealTimers()
    env.close()
  })
  function holdOnce(words: string) {
    const db = env.DB
    let there: () => void = () => undefined
    let go: () => void = () => undefined
    const reached = new Promise<void>((done) => (there = done))
    const gate = new Promise<void>((done) => (go = done))
    let held = false
    const late = <T extends object>(statement: T): T =>
      new Proxy(statement, {
        get(target, key) {
          const value: unknown = Reflect.get(target, key, target)
          if (typeof value !== 'function') return value
          if (key === 'bind') return (...given: unknown[]) => late(value.apply(target, given) as T)
          if (key !== 'first' && key !== 'all' && key !== 'run') return value.bind(target) as unknown
          return async (...given: unknown[]) => {
            there()
            await gate
            return value.apply(target, given) as unknown
          }
        },
      })
    env.DB = new Proxy(db, {
      get(target, key) {
        const value: unknown = Reflect.get(target, key, target)
        if (key !== 'prepare' || typeof value !== 'function') return value
        return (query: string) => {
          const statement = value.call(target, query) as D1PreparedStatement
          if (held || !query.includes(words)) return statement
          held = true
          return late(statement)
        }
      },
    })
    return { reached, go }
  }
  describe('made and listed', () => {
    test('a writer makes one and is answered with its pointer; a reader cannot', async () => {
      const made = await makeChat()
      expect(made.status).toBe(201)
      expect(made.json).toEqual({ v: 1, chat: expect.stringMatching(/^c_[0-9a-f]{32}$/) })
      expect((await makeChat(people.writer)).status).toBe(201)
      expect((await makeChat(people.linkWriter)).status).toBe(201)
      expect((await makeChat(people.reader)).status).toBe(403)
      expect((await makeChat(people.linkReader)).status).toBe(403)
      expect((await makeChat(people.stranger)).status).toBe(404)
    })
    test('everybody the space reaches lists it at their role, and nobody else', async () => {
      const chat = await chatOfOwner()
      const roles = {
        owner: 'owner',
        writer: 'write',
        reader: 'read',
        linkWriter: 'write',
        linkReader: 'read',
      } as const
      for (const [who, role] of Object.entries(roles)) {
        const listed = await list(people[who as keyof People])
        expect(
          listed.map((one) => [one.id, one.role, one.members]),
          who,
        ).toEqual([[chat, role, 5]])
      }
      expect(await list(people.stranger)).toEqual([])
      expect((await call(env, `/v2/chats/${chat}/events`, { token: people.stranger })).status).toBe(404)
    })
    test('is listed by the name of its pointer file, wherever that lies, and by none before it has one', async () => {
      const bare = await chatOfOwner()
      const named = await chatOfOwner()
      const file = await chatFile('Projects/Thesis talk.chat', chatText({ v: 1, chat: named }))
      for (const token of [people.reader, people.linkReader]) {
        const listed = await list(token)
        expect(listed.map((one) => [one.id, one.name, one.file]).sort()).toEqual(
          [
            [bare, undefined, undefined],
            [named, 'Thesis talk', file],
          ].sort(),
        )
      }
    })
    test('its name goes to whoever may read its pointer and to nobody else', async () => {
      const named = await chatOfOwner()
      const file = await chatFile('Private.chat', chatText({ v: 1, chat: named }))
      const other = await chatFile('Other.md', 'A note beside it\n')
      await call(env, `/v1/spaces/${spaceId}/share/invite?item=${other}`, {
        token: people.owner,
        body: { email: 'stranger@example.com', role: 'read' },
      })
      expect(await list(people.stranger)).toEqual([])
      await call(env, `/v1/spaces/${spaceId}/share/invite?item=${file}`, {
        token: people.owner,
        body: { email: 'stranger@example.com', role: 'read' },
      })
      expect((await list(people.stranger)).map((one) => [one.id, one.name, one.file])).toEqual([
        [named, 'Private', file],
      ])
      await call(env, `/v1/notes/${file}`, { method: 'DELETE', token: people.owner })
      expect((await list(people.owner)).map((one) => one.id)).not.toContain(named)
    })
    test('its members are everybody the space reaches, by name and role, with no address', async () => {
      const chat = await chatOfOwner()
      const { json } = await call<{ members: { who: string; role: string }[] }>(env, `/v2/chats/${chat}/members`, {
        token: people.linkReader,
      })
      expect(json.members.map((one) => one.who).sort()).toEqual(
        [
          `user:${ids.owner}`,
          `user:${ids.writer}`,
          `user:${ids.reader}`,
          `user:${ids.linkWriter}`,
          `user:${ids.linkReader}`,
        ].sort(),
      )
      expect(json.members[0]).toMatchObject({ who: `user:${ids.owner}`, role: 'owner' })
      expect(JSON.stringify(json)).not.toContain('@example.com')
    })
  })
  describe('who may do what (4.6)', () => {
    test('writers post and readers are refused, however they came in', async () => {
      const chat = await chatOfOwner()
      for (const who of ['owner', 'writer', 'linkWriter'] as const) {
        const { results } = await send(people[who], chat, postOf(`hello from ${who}`))
        expect(results[0], who).toMatchObject({ seq: expect.any(Number) })
      }
      for (const who of ['reader', 'linkReader'] as const) {
        const { results } = await send(people[who], chat, postOf('let me in'))
        expect(results[0], who).toMatchObject({ refused: 'role' })
      }
      expect((await send(people.stranger, chat, postOf('hi'))).status).toBe(404)
      const page = await events(people.reader, chat)
      expect(page.events.map((one) => one.author)).toEqual([
        `user:${ids.owner}`,
        `user:${ids.writer}`,
        `user:${ids.linkWriter}`,
      ])
    })
    test('edits are the author’s; deletes the author’s or the owner’s', async () => {
      const chat = await chatOfOwner()
      const mine = postOf('owner words')
      const theirs = postOf('writer words')
      await send(people.owner, chat, mine)
      await send(people.writer, chat, theirs)
      const edit = (target: string) => ({ kind: 'edit', id: id(), target, body: 'changed' })
      const remove = (target: string) => ({ kind: 'delete', id: id(), target })
      expect((await send(people.writer, chat, edit(mine.message))).results[0]).toMatchObject({
        refused: 'role',
      })
      expect((await send(people.writer, chat, edit(theirs.message))).results[0]?.id).toBeTruthy()
      expect((await send(people.writer, chat, remove(mine.message))).results[0]).toMatchObject({
        refused: 'role',
      })
      expect((await send(people.owner, chat, remove(theirs.message))).results[0]).toMatchObject({
        seq: expect.any(Number),
      })
      expect((await send(people.writer, chat, edit(theirs.message))).results[0]).toMatchObject({
        refused: 'gone',
      })
      const page = await state(people.reader, chat)
      expect(page.messages.map((one) => one.id)).toEqual([mine.message])
      expect(page.seq).toBe(4)
    })
    test('an edit keeps the earlier wording as history', async () => {
      const chat = await chatOfOwner()
      const post = postOf('first')
      await send(people.writer, chat, post)
      at(201_000)
      await send(people.writer, chat, {
        kind: 'edit',
        id: id(),
        target: post.message,
        body: 'second',
      })
      const [message] = (await state(people.owner, chat)).messages
      expect(message).toMatchObject({
        body: 'second',
        editedAt: T0 + 201_000,
        history: [{ body: 'first', at: T0 + 200_000 }],
      })
    })
    test('the owner decides who may post; writers set the topic', async () => {
      const chat = await chatOfOwner()
      const patch = (token: string, body: Record<string, unknown>) =>
        call(env, `/v2/chats/${chat}`, { method: 'PATCH', token, body })
      expect((await patch(people.writer, { posting: 'owner' })).json.error).toBe('role')
      expect((await patch(people.linkWriter, { topic: 'Drafts' })).status).toBe(200)
      expect((await patch(people.linkReader, { topic: 'Mine' })).json.error).toBe('role')
      expect((await patch(people.writer, { topic: 'Chapters' })).status).toBe(200)
      expect((await patch(people.owner, { posting: 'owner' })).status).toBe(200)
      expect((await send(people.writer, chat, postOf('may I?'))).results[0]).toMatchObject({
        refused: 'posting',
      })
      expect((await send(people.reader, chat, postOf('and I?'))).results[0]).toMatchObject({
        refused: 'role',
      })
      expect((await send(people.owner, chat, postOf('announcement'))).results[0]?.id).toBeTruthy()
      at(202_000)
      await fire(logs.of(chat))
      expect((await list(people.writer))[0]?.meta).toEqual({
        topic: 'Chapters',
        posting: 'owner',
        slowmode: 0,
      })
      expect((await state(people.writer, chat)).meta.topic).toBe('Chapters')
    })
    test('slowmode holds a writer, not the owner', async () => {
      const chat = await chatOfOwner()
      await call(env, `/v2/chats/${chat}`, {
        method: 'PATCH',
        token: people.owner,
        body: { slowmode: 30 },
      })
      expect((await send(people.writer, chat, postOf('one'))).results[0]?.id).toBeTruthy()
      expect((await send(people.writer, chat, postOf('two'))).results[0]).toMatchObject({
        refused: 'slow',
      })
      expect((await send(people.owner, chat, postOf('a'), postOf('b'))).results).toHaveLength(2)
      at(231_000)
      expect((await send(people.writer, chat, postOf('three'))).results[0]).toMatchObject({
        seq: expect.any(Number),
      })
    })
    test('a resend is the same event, answered with the place it already has', async () => {
      const chat = await chatOfOwner()
      const post = postOf('once')
      const first = await send(people.writer, chat, post)
      at(205_000)
      const again = await send(people.writer, chat, post)
      expect(again.results).toEqual(first.results)
      expect((await events(people.owner, chat)).events).toHaveLength(1)
    })
    test('a body with an event that does not check is refused whole', async () => {
      const chat = await chatOfOwner()
      const bad = await send(people.writer, chat, postOf('fine'), { kind: 'post', id: id() })
      expect(bad.status).toBe(400)
      expect((await events(people.owner, chat)).events).toEqual([])
    })
    test('reactions and votes are sets per person, and a poll stops at its end', async () => {
      const chat = await chatOfOwner()
      const poll = postOf('', {
        poll: { question: 'When?', answers: ['Mon', 'Tue'], several: false, ends: T0 + 300_000 },
      })
      await send(people.owner, chat, poll)
      const react = (on: boolean) => ({
        kind: 'react',
        id: id(),
        target: poll.message,
        emoji: '👍',
        on,
      })
      const vote = (answers: number[]) => ({
        kind: 'vote',
        id: id(),
        target: poll.message,
        answers,
      })
      await send(people.writer, chat, react(true), react(true), vote([1]))
      await send(people.linkWriter, chat, react(true), vote([0]))
      await send(people.writer, chat, react(false))
      expect((await send(people.writer, chat, vote([0, 1]))).results[0]).toMatchObject({
        refused: 'invalid',
      })
      expect((await send(people.reader, chat, react(true))).results[0]).toMatchObject({
        refused: 'role',
      })
      const [message] = (await state(people.owner, chat)).messages
      expect(message?.reactions).toEqual({ '👍': [`user:${ids.linkWriter}`] })
      expect(message?.poll?.votes).toEqual({
        [`user:${ids.writer}`]: [1],
        [`user:${ids.linkWriter}`]: [0],
      })
      at(400_000)
      expect((await send(people.writer, chat, vote([0]))).results[0]).toMatchObject({
        refused: 'gone',
      })
    })
    test('only its author closes a poll, and no vote counts after', async () => {
      const chat = await chatOfOwner()
      const poll = postOf('', { poll: { question: 'When?', answers: ['Mon', 'Tue'], several: true } })
      await send(people.writer, chat, poll)
      const vote = (answers: number[], close?: true) => ({
        kind: 'vote',
        id: id(),
        target: poll.message,
        answers,
        ...(close ? { close } : {}),
      })
      await send(people.linkWriter, chat, vote([0, 1]))
      expect((await send(people.owner, chat, vote([], true))).results[0]).toMatchObject({ refused: 'role' })
      at(210_000)
      expect((await send(people.writer, chat, vote([1], true))).results[0]).toMatchObject({
        seq: expect.any(Number),
      })
      at(211_000)
      expect((await send(people.owner, chat, vote([0]))).results[0]).toMatchObject({ refused: 'gone' })
      const [message] = (await state(people.owner, chat)).messages
      expect(message?.poll).toMatchObject({
        ends: T0 + 210_000,
        votes: { [`user:${ids.linkWriter}`]: [0, 1], [`user:${ids.writer}`]: [1] },
      })
    })
    test('ten posts in ten seconds is the most one person sends', async () => {
      const chat = await chatOfOwner()
      const posts = Array.from({ length: 11 }, (_, at) => postOf(`burst ${at}`))
      const { results } = await send(people.writer, chat, ...posts)
      expect(results.slice(0, 10).every((one) => 'seq' in one)).toBe(true)
      expect(results[10]).toMatchObject({ refused: 'rate' })
      at(211_000)
      expect((await send(people.writer, chat, postOf('later'))).results[0]).toMatchObject({
        seq: expect.any(Number),
      })
    })
    test('a reply moves its message’s count, and needs a message to answer', async () => {
      const chat = await chatOfOwner()
      const top = postOf('top')
      await send(people.owner, chat, top)
      expect((await send(people.writer, chat, postOf('under', { parent: top.message }))).results[0]).toMatchObject({
        seq: 2,
      })
      expect((await send(people.writer, chat, postOf('nowhere', { parent: 'msg-missing' }))).results[0]).toMatchObject({
        refused: 'gone',
      })
      const page = await state(people.owner, chat)
      expect(page.messages.find((one) => one.id === top.message)?.replies).toBe(1)
    })
    test('a deleted message takes no more replies or quotes', async () => {
      const chat = await chatOfOwner()
      const top = postOf('soon gone')
      await send(people.owner, chat, top)
      await send(people.owner, chat, { kind: 'delete', id: id(), target: top.message })
      for (const extra of [{ parent: top.message }, { quote: top.message }]) {
        expect((await send(people.writer, chat, postOf('too late', extra))).results[0]).toMatchObject({
          refused: 'gone',
        })
      }
    })
  })
  describe('a message its author took back', () => {
    const remove = (target: string) => ({ kind: 'delete', id: id(), target })
    const settled = { seq: 0 }
    test('a delete that comes before its post keeps the post off the log, sent again or not', async () => {
      const chat = await chatOfOwner()
      const post = postOf('never mind')
      const taken = remove(post.message)
      expect((await send(people.writer, chat, taken)).results[0]).toMatchObject(settled)
      expect((await send(people.writer, chat, post)).results[0]).toMatchObject(settled)
      expect((await send(people.writer, chat, post, taken)).results).toMatchObject([settled, settled])
      expect((await events(people.owner, chat)).events).toEqual([])
      expect((await state(people.owner, chat)).messages).toEqual([])
    })
    test('no order of a post, its delete and both sent again leaves the message, and none is refused', async () => {
      const orders = ['PPDD', 'PDPD', 'PDDP', 'DPPD', 'DPDP', 'DDPP']
      for (const who of ['writer', 'owner'] as const) {
        for (const order of orders) {
          const chat = await chatOfOwner()
          const post = postOf(`${who} ${order}`)
          const taken = remove(post.message)
          for (const step of order) {
            const { results } = await send(people[who], chat, step === 'P' ? post : taken)
            expect(results[0], `${who} ${order}`).toMatchObject({ seq: expect.any(Number) })
          }
          const left = (await state(people.reader, chat)).messages.filter((one) => !one.deleted)
          expect(left, `${who} ${order}`).toEqual([])
        }
      }
    })
    test('a delete stops only its sender’s post: another member’s delete of the id does not', async () => {
      const chat = await chatOfOwner()
      const post = postOf('mine')
      expect((await send(people.linkWriter, chat, remove(post.message))).results[0]).toMatchObject(settled)
      expect((await send(people.writer, chat, post)).results[0]).toMatchObject({ seq: 1 })
      expect((await send(people.linkWriter, chat, remove(post.message))).results[0]).toMatchObject({
        refused: 'role',
      })
      expect((await state(people.owner, chat)).messages.map((one) => one.body)).toEqual(['mine'])
    })
    test('a scheduled post taken back before it arrived is not held', async () => {
      const chat = await chatOfOwner()
      const later = postOf('tomorrow')
      await send(people.writer, chat, remove(later.message))
      const held = { kind: 'schedule', id: id(), sendAt: T0 + 900_000, post: later }
      expect((await send(people.writer, chat, held)).results[0]).toMatchObject(settled)
      const listed = await call<{ scheduled: unknown[] }>(env, `/v2/chats/${chat}/scheduled`, {
        token: people.writer,
      })
      expect(listed.json.scheduled).toEqual([])
    })
    test('a reader may take back nothing, and an event aimed at a message not here is gone before any right', async () => {
      const chat = await chatOfOwner()
      const post = postOf('still mine')
      expect((await send(people.reader, chat, remove(post.message))).results[0]).toMatchObject({ refused: 'role' })
      expect((await send(people.writer, chat, post)).results[0]).toMatchObject({ seq: 1 })
      const edit = { kind: 'edit', id: id(), target: 'msg-missing', body: 'again' }
      expect((await send(people.writer, chat, edit)).results[0]).toMatchObject({ refused: 'gone' })
      expect((await send(people.reader, chat, edit)).results[0]).toMatchObject({ refused: 'gone' })
    })
    test('a scheduled post that no longer reads is neither placed nor dropped, and the one beside it is placed (lxorb/orden-issues#2210)', async () => {
      const chat = await chatOfOwner()
      const bad = postOf('broken')
      const good = postOf('at nine')
      await send(
        people.writer,
        chat,
        { kind: 'schedule', id: id(), sendAt: T0 + 260_000, post: bad },
        { kind: 'schedule', id: id(), sendAt: T0 + 260_000, post: good },
      )
      const db = logs.of(chat).state.db
      db.exec(`update scheduled set post = '{"broken":true}' where message = '${bad.message}'`)
      at(260_000)
      await fire(logs.of(chat))
      expect(
        (await events(people.owner, chat)).events.map((one) => (one.kind === 'post' ? one.body : one.kind)),
      ).toEqual(['at nine'])
      expect(db.prepare('select message from scheduled where message = ?').all(bad.message)).toEqual([
        { message: bad.message },
      ])
    })
    test('a scheduled post taken back while it is being sent is not placed', async () => {
      const chat = await chatOfOwner()
      const later = postOf('at nine')
      await send(people.writer, chat, { kind: 'schedule', id: id(), sendAt: T0 + 260_000, post: later })
      at(260_000)
      const sending = holdOnce('u.id = ?1')
      const firing = fire(logs.of(chat))
      await sending.reached
      expect((await send(people.writer, chat, remove(later.message))).results[0]).toMatchObject(settled)
      sending.go()
      await firing
      expect((await events(people.owner, chat)).events).toEqual([])
    })
    test('a scheduled post taken back while its files are looked up is not held', async () => {
      const chat = await chatOfOwner()
      const bytes = new Uint8Array([4, 3, 2, 1])
      const digest = await crypto.subtle.digest('SHA-256', bytes)
      const hash = [...new Uint8Array(digest)].map((one) => one.toString(16).padStart(2, '0')).join('')
      await call(env, `/v2/blobs/${hash}`, {
        method: 'PUT',
        token: people.writer,
        raw: bytes,
        headers: { 'content-type': 'image/png' },
      })
      const later = postOf('with a picture', { files: [{ hash, name: 'figure.png', size: 4, type: 'image/png' }] })
      const looking = holdOnce('from blobs where user_id')
      const scheduling = send(people.writer, chat, { kind: 'schedule', id: id(), sendAt: T0 + 900_000, post: later })
      await looking.reached
      expect((await send(people.writer, chat, remove(later.message))).results[0]).toMatchObject(settled)
      looking.go()
      expect((await scheduling).results[0]).toMatchObject(settled)
      const listed = await call<{ scheduled: unknown[] }>(env, `/v2/chats/${chat}/scheduled`, {
        token: people.writer,
      })
      expect(listed.json.scheduled).toEqual([])
    })
    test('a delete that comes while its post waits on the account keeps the post off the log', async () => {
      const chat = await chatOfOwner()
      const post = postOf('racing')
      const blocking = holdOnce('from chat_blocks where blocked')
      const placing = send(people.writer, chat, post)
      await blocking.reached
      expect((await send(people.writer, chat, remove(post.message))).results[0]).toMatchObject(settled)
      blocking.go()
      expect((await placing).results[0]).toMatchObject(settled)
      expect((await events(people.owner, chat)).events).toEqual([])
    })
    test('what the author sent about a message they took back is settled, arrived or not; another member’s is gone', async () => {
      for (const arrived of [false, true]) {
        const chat = await chatOfOwner()
        const post = postOf('soon taken back')
        if (arrived) await send(people.writer, chat, post)
        await send(people.writer, chat, remove(post.message))
        const about = [
          { kind: 'react', id: id(), target: post.message, emoji: '👍', on: true },
          { kind: 'edit', id: id(), target: post.message, body: 'again' },
          { kind: 'pin', id: id(), target: post.message, on: true },
          remove(post.message),
        ]
        const { results } = await send(people.writer, chat, ...about)
        expect(results, String(arrived)).toMatchObject([settled, settled, settled, settled])
        const theirs = { kind: 'react', id: id(), target: post.message, emoji: '👍', on: true }
        expect((await send(people.linkWriter, chat, theirs)).results[0], String(arrived)).toMatchObject({
          refused: 'gone',
        })
        expect(
          (await events(people.owner, chat)).events.map((one) => one.kind),
          String(arrived),
        ).toEqual(arrived ? ['post', 'delete'] : [])
      }
    })
  })
  describe('two posts of one message (lxorb/orden-issues#2179)', () => {
    const scheduledOf = async (chat: string) =>
      (await call<{ scheduled: unknown[] }>(env, `/v2/chats/${chat}/scheduled`, { token: people.writer })).json
        .scheduled
    test('one post sent twice at once is placed once, and both sends hear its place', async () => {
      const chat = await chatOfOwner()
      const post = postOf('twice')
      const blocking = holdOnce('from chat_blocks where blocked')
      const placing = send(people.writer, chat, post)
      await blocking.reached
      expect((await send(people.writer, chat, post)).results[0]).toMatchObject({ seq: 1 })
      blocking.go()
      expect((await placing).results[0]).toMatchObject({ seq: 1 })
      expect((await events(people.owner, chat)).events.map((one) => one.id)).toEqual([post.id])
    })
    test('a second post of their own message is settled for the author, and refused for anyone else', async () => {
      for (const who of ['writer', 'linkWriter'] as const) {
        const chat = await chatOfOwner()
        const first = postOf('now')
        const second = { ...first, id: id() }
        const blocking = holdOnce('from chat_blocks where blocked')
        const placing = send(people[who], chat, first)
        await blocking.reached
        expect((await send(people.writer, chat, second)).results[0], who).toMatchObject({ seq: 1 })
        blocking.go()
        expect((await placing).results[0], who).toMatchObject(who === 'writer' ? { seq: 0 } : { refused: 'invalid' })
        expect(
          (await events(people.owner, chat)).events.map((one) => one.id),
          who,
        ).toEqual([second.id])
      }
    })
    test('Send now of a scheduled post leaves one post and nothing held, whether it or the alarm comes first', async () => {
      for (const first of ['send now', 'alarm'] as const) {
        const chat = await chatOfOwner()
        const later = postOf('at nine')
        await send(people.writer, chat, { kind: 'schedule', id: id(), sendAt: T0 + 260_000, post: later })
        at(260_000)
        const now = { ...postOf('at nine'), message: later.message }
        if (first === 'alarm') {
          await fire(logs.of(chat))
          expect((await send(people.writer, chat, now)).results[0], first).toMatchObject({ seq: 0 })
        } else {
          const sending = holdOnce('u.id = ?1')
          const firing = fire(logs.of(chat))
          await sending.reached
          expect((await send(people.writer, chat, now)).results[0], first).toMatchObject({ seq: 1 })
          sending.go()
          await firing
        }
        expect(
          (await events(people.owner, chat)).events.map((one) => one.kind),
          first,
        ).toEqual(['post'])
        expect(await scheduledOf(chat), first).toEqual([])
        at(200_000)
      }
    })
    test('a second post of their own message in other words is refused, sent or scheduled, and the chat keeps the first', async () => {
      const chat = await chatOfOwner()
      const later = postOf('old words')
      await send(people.writer, chat, { kind: 'schedule', id: id(), sendAt: T0 + 260_000, post: later })
      at(260_000)
      await fire(logs.of(chat))
      const rewritten = { ...postOf('new words'), message: later.message }
      const again = { kind: 'schedule', id: id(), sendAt: T0 + 900_000, post: rewritten }
      expect((await send(people.writer, chat, again)).results[0]).toMatchObject({ refused: 'invalid' })
      expect((await send(people.writer, chat, rewritten)).results[0]).toMatchObject({ refused: 'invalid' })
      expect((await send(people.writer, chat, { ...later, id: id() })).results[0]).toMatchObject({ seq: 0 })
      expect((await state(people.owner, chat)).messages.map((one) => one.body)).toEqual(['old words'])
      expect(await scheduledOf(chat)).toEqual([])
    })
    test('a post held for later is not held once its author’s post of it came while its files were looked up', async () => {
      const chat = await chatOfOwner()
      const bytes = new Uint8Array([7, 7, 7, 7])
      const digest = await crypto.subtle.digest('SHA-256', bytes)
      const hash = [...new Uint8Array(digest)].map((one) => one.toString(16).padStart(2, '0')).join('')
      await call(env, `/v2/blobs/${hash}`, {
        method: 'PUT',
        token: people.writer,
        raw: bytes,
        headers: { 'content-type': 'image/png' },
      })
      const later = postOf('later', { files: [{ hash, name: 'figure.png', size: 4, type: 'image/png' }] })
      const looking = holdOnce('from blobs where user_id')
      const held = { kind: 'schedule', id: id(), sendAt: T0 + 900_000, post: later }
      const scheduling = send(people.writer, chat, held)
      await looking.reached
      expect((await send(people.writer, chat, { ...later, id: id() })).results[0]).toMatchObject({
        seq: 1,
      })
      looking.go()
      expect((await scheduling).results[0]).toMatchObject({ seq: 0 })
      expect(await scheduledOf(chat)).toEqual([])
    })
  })
  describe('live', () => {
    test('a post reaches every other socket, and its sender hears its place', async () => {
      const chat = await chatOfOwner()
      const owner = await socketOf('owner', chat)
      const writer = await socketOf('writer', chat)
      owner.take()
      writer.take()
      const post = postOf('live')
      await say(logs.of(chat), writer, { t: 'send', event: post })
      expect(writer.take()).toEqual([{ t: 'placed', id: post.id, seq: 1, at: T0 + 200_000 }])
      const [heard] = owner.takeOf('events')
      expect(heard?.events).toMatchObject([
        { kind: 'post', id: post.id, body: 'live', seq: 1, author: `user:${ids.writer}` },
      ])
    })
    test('a device catches up from the seq it holds, or is told it is too far behind', async () => {
      const chat = await chatOfOwner()
      await send(people.owner, chat, postOf('one'), postOf('two'), postOf('three'))
      const again = await socketOf('writer', chat, 1)
      expect(again.takeOf('events')[0]?.events.map((one) => one.seq)).toEqual([2, 3])
      logs.of(chat).state.db
        .exec(`with recursive n(i) as (select 4 union all select i + 1 from n where i < ${MOST_BEHIND + 4})
        insert into events (seq, id, kind, author, at, body)
        select i, 'filler' || i, 'meta', 'user:x', 1, '{"kind":"meta","id":"x","topic":""}' from n`)
      const behind = await socketOf('writer', chat, 1)
      expect(behind.takeOf('behind')).toEqual([{ t: 'behind', seq: MOST_BEHIND + 4 }])
    })
    test('a reader’s socket is refused a post, and types nothing', async () => {
      const chat = await chatOfOwner()
      const reader = await socketOf('reader', chat)
      const owner = await socketOf('owner', chat)
      reader.take()
      owner.take()
      const post = postOf('sneaky')
      await say(logs.of(chat), reader, { t: 'send', event: post })
      expect(reader.take()).toEqual([{ t: 'refused', id: post.id, error: 'role' }])
      await say(logs.of(chat), reader, { t: 'typing' })
      expect(owner.take()).toEqual([])
      await say(logs.of(chat), reader, 'not a frame')
      expect(reader.take()).toEqual([{ t: 'refused', id: null, error: 'invalid' }])
    })
    test('typing is relayed at most every three seconds and never stored', async () => {
      const chat = await chatOfOwner()
      const owner = await socketOf('owner', chat)
      const writer = await socketOf('writer', chat)
      owner.take()
      await say(logs.of(chat), writer, { t: 'typing' })
      await say(logs.of(chat), writer, { t: 'typing' })
      expect(owner.take()).toEqual([{ t: 'typing', who: `user:${ids.writer}` }])
      at(203_100)
      await say(logs.of(chat), writer, { t: 'typing', parent: 'msg00000001' })
      expect(owner.take()).toEqual([{ t: 'typing', who: `user:${ids.writer}`, parent: 'msg00000001' }])
    })
    test('a device that closes is closed back, so a phone lets the socket go at once (lxorb/orden-issues#1508)', async () => {
      const chat = await chatOfOwner()
      const writer = await socketOf('writer', chat)
      const closing = vi.spyOn(writer, 'close')
      await hangUp(logs.of(chat), writer)
      expect(closing.mock.calls).toEqual([[1000]])
    })
    test('who is here is said as people come and go', async () => {
      const chat = await chatOfOwner()
      const owner = await socketOf('owner', chat)
      await socketOf('writer', chat)
      const writer = logs.of(chat).state.getWebSockets(`user:${ids.writer}`)[0]
      expect(owner.takeOf('here').at(-1)?.who.sort()).toEqual([`user:${ids.owner}`, `user:${ids.writer}`].sort())
      if (writer) await hangUp(logs.of(chat), writer)
      expect(owner.takeOf('here').at(-1)?.who).toEqual([`user:${ids.owner}`])
    })
    test('somebody who appears offline is not here and types nothing, from their next socket or at once', async () => {
      const chat = await chatOfOwner()
      const writer = await socketOf('writer', chat)
      const appear = (availability: string) =>
        call(env, '/v2/me/profile', { method: 'PUT', token: people.owner, body: { availability } })
      await appear('offline')
      const owner = await socketOf('owner', chat)
      expect(writer.takeOf('here').at(-1)?.who).toEqual([`user:${ids.writer}`])
      await say(logs.of(chat), owner, { t: 'typing' })
      expect(writer.takeOf('typing')).toEqual([])
      await appear('dnd')
      expect(writer.takeOf('here').at(-1)?.who.sort()).toEqual([`user:${ids.owner}`, `user:${ids.writer}`].sort())
      await appear('offline')
      expect(writer.takeOf('here').at(-1)?.who).toEqual([`user:${ids.writer}`])
    })
    test('read places follow the reader’s own devices and reach nobody else (lxorb/orden-issues#1899)', async () => {
      const chat = await chatOfOwner()
      await send(people.owner, chat, postOf('one'), postOf('two'))
      const owner = await socketOf('owner', chat)
      const laptop = await socketOf('writer', chat)
      const phone = await socketOf('writer', chat)
      for (const one of [owner, laptop, phone]) one.take()
      await say(logs.of(chat), laptop, { t: 'read', seq: 2 })
      await say(logs.of(chat), owner, { t: 'read', seq: 1 })
      expect(phone.take()).toEqual([{ t: 'read', who: `user:${ids.writer}`, seq: 2 }])
      expect(owner.take()).toEqual([])
      expect(laptop.take()).toEqual([])
      const late = await socketOf('reader', chat)
      expect(late.takeOf('read')).toEqual([])
      const again = await socketOf('writer', chat)
      expect(again.takeOf('read')).toEqual([])
    })
    test('taking somebody out closes their socket', async () => {
      const chat = await chatOfOwner()
      const writer = await socketOf('writer', chat)
      const reader = await socketOf('reader', chat)
      expect(env.db.prepare('select count(*) as n from chat_sockets').get()).toEqual({ n: 2 })
      await call(env, `/v1/spaces/${spaceId}/share/members/writer@example.com`, {
        method: 'DELETE',
        token: people.owner,
      })
      expect(writer.closed).toBe(true)
      expect(writer.closedWith?.code).toBe(1008)
      expect(reader.closed).toBe(false)
      expect(env.db.prepare('select count(*) as n from chat_sockets').get()).toEqual({ n: 1 })
    })
    test('ending somebody’s other sessions closes only the ended one, as signed out', async () => {
      const chat = await chatOfOwner()
      const ended = await socketOf('writer', chat, undefined, await sha256(people.writer))
      const kept = await signIn(env, 'writer@example.com')
      const staying = await socketOf('writer', chat, undefined, await sha256(kept))
      await call(env, '/v1/sessions', { method: 'DELETE', token: kept })
      expect(ended.closedWith?.code).toBe(4401)
      expect(staying.closed).toBe(false)
    })
    test('taking somebody out a day after they opened the chat still closes their socket', async () => {
      const chat = await chatOfOwner()
      const writer = await socketOf('writer', chat)
      at(25 * 60 * 60 * 1000)
      await socketOf('reader', await chatOfOwner())
      await socketOf('reader', chat)
      await call(env, `/v1/spaces/${spaceId}/share/members/writer@example.com`, {
        method: 'DELETE',
        token: people.owner,
      })
      expect(writer.closed).toBe(true)
    })
    test('a row a day old whose socket is gone is cleared by the next join', async () => {
      const chat = await chatOfOwner()
      const other = await chatOfOwner()
      await socketOf('writer', chat)
      for (const socket of logs.of(chat).state.getWebSockets()) logs.of(chat).state.drop(socket)
      at(25 * 60 * 60 * 1000)
      await socketOf('reader', other)
      await logs.of(other).state.idle()
      expect(env.db.prepare('select chat_id, who from chat_sockets').all()).toEqual([
        { chat_id: other, who: ids.reader },
      ])
    })
    test('taking somebody out reaches every chat they have open, past two hundred', async () => {
      const chatRow = env.db.prepare('insert into chats (id, space_id, created_at) values (?, ?, 0)')
      const socketRow = env.db.prepare(
        'insert into chat_sockets (chat_id, space_id, who, opened_at) values (?, ?, ?, ?)',
      )
      for (let n = 0; n < 250; n++) {
        const other = `!${String(n).padStart(3, '0')}`
        chatRow.run(other, spaceId)
        socketRow.run(other, spaceId, ids.writer, Date.now())
      }
      const chat = await chatOfOwner()
      const writer = await socketOf('writer', chat)
      await call(env, `/v1/spaces/${spaceId}/share/members/writer@example.com`, {
        method: 'DELETE',
        token: people.owner,
      })
      expect(writer.closed).toBe(true)
      expect(logs.asked.filter((one) => one.ask === 'revoke')).toHaveLength(251)
    })
    test('a device closing while another of the same person joins leaves the row', async () => {
      const chat = await chatOfOwner()
      const laptop = await socketOf('writer', chat)
      const prepare = env.DB.prepare.bind(env.DB)
      let pending = true
      env.DB.prepare = (sql: string) => {
        const statement = prepare(sql)
        if (!pending || !sql.trimStart().startsWith('insert into chat_sockets')) return statement
        pending = false
        const bind = statement.bind.bind(statement)
        statement.bind = (...values: unknown[]) => {
          const bound = bind(...values)
          const run = bound.run.bind(bound)
          bound.run = (async () => {
            const done = await run()
            await hangUp(logs.of(chat), laptop)
            return done
          }) as typeof bound.run
          return bound
        }
        return statement
      }
      const phone = await socketOf('writer', chat)
      env.DB.prepare = prepare
      expect(phone.closed).toBe(false)
      expect(env.db.prepare('select who from chat_sockets where chat_id = ?').all(chat)).toEqual([{ who: ids.writer }])
    })
    test('somebody taken out where no revocation reached is closed within a minute', async () => {
      const chat = await chatOfOwner()
      const writer = await socketOf('writer', chat, undefined, await sha256(people.writer))
      const owner = await socketOf('owner', chat, undefined, await sha256(people.owner))
      env.db.prepare("delete from space_members where space_id = ? and email = 'writer@example.com'").run(spaceId)
      at(400_000)
      await say(logs.of(chat), owner, { t: 'send', event: postOf('still there?') })
      expect(writer.closed).toBe(true)
      expect(writer.closedWith?.code).toBe(1008)
      expect(owner.closed).toBe(false)
    })
    test('a writer made a reader where no revocation reached posts no more within a minute', async () => {
      const chat = await chatOfOwner()
      const writer = await socketOf('writer', chat, undefined, await sha256(people.writer))
      env.db
        .prepare("update space_members set role = 'read' where space_id = ? and email = 'writer@example.com'")
        .run(spaceId)
      at(400_000)
      writer.take()
      const post = postOf('still?')
      await say(logs.of(chat), writer, { t: 'send', event: post })
      expect(writer.closed).toBe(false)
      expect(writer.take()).toEqual([{ t: 'refused', id: post.id, error: 'role' }])
    })
    test('a writer taken down to reading keeps the socket and posts no more', async () => {
      const chat = await chatOfOwner()
      const writer = await socketOf('writer', chat)
      await call(env, `/v1/spaces/${spaceId}/share/members/writer@example.com`, {
        method: 'PATCH',
        token: people.owner,
        body: { role: 'read' },
      })
      writer.take()
      const post = postOf('still?')
      await say(logs.of(chat), writer, { t: 'send', event: post })
      expect(writer.closed).toBe(false)
      expect(writer.take()).toEqual([{ t: 'refused', id: post.id, error: 'role' }])
    })
    test('a guest taken out is closed out by the id the link gave them', async () => {
      const chat = await chatOfOwner()
      const visitor = await pointerGuest(chat)
      const reached = await reachAs(env, { id: visitor.id, guest: true }, chat)
      if (!reached) throw new Error('the guest does not reach its chat')
      const socket = await open(
        logs.of(chat),
        { id: visitor.id, guest: true, who: `guest:${visitor.id}`, role: reached.role, device: 'device-guest' },
        { chat, space: reached.space },
      )
      await call(env, `/v1/spaces/${spaceId}/share/guests/${visitor.id}?item=${visitor.file}`, {
        method: 'DELETE',
        token: people.owner,
      })
      expect(socket.closed).toBe(true)
    })
    test('a guest of the whole space reaches no chat of it (lxorb/orden-issues#1973)', async () => {
      const chat = await chatOfOwner()
      const visitor = await pastGuest(env, spaceId)
      expect(await list(visitor.token)).toEqual([])
      expect(await reachAs(env, { id: visitor.id, guest: true }, chat)).toBeNull()
      expect((await reaching(env, chat)).map((one) => one.id)).not.toContain(visitor.id)
      expect((await call(env, `/v2/chats/${chat}/events`, { token: visitor.token })).status).toBe(404)
      expect((await makeChat(visitor.token)).status).toBe(404)
      const { json } = await call<{ members: { who: string }[] }>(env, `/v2/chats/${chat}/members`, {
        token: people.owner,
      })
      expect(json.members.map((one) => one.who)).not.toContain(`guest:${visitor.id}`)
    })
  })
  describe('counted and poked', () => {
    test('mentions count until read, and the listing says so within a second', async () => {
      const chat = await chatOfOwner()
      await send(people.owner, chat, postOf('look', { mentions: [`user:${ids.writer}`] }))
      at(201_000)
      await fire(logs.of(chat))
      expect((await list(people.writer))[0]).toMatchObject({
        id: chat,
        lastSeq: 1,
        lastAt: T0 + 200_000,
        lastBy: `user:${ids.owner}`,
        readSeq: 0,
        mentions: 1,
      })
      expect((await list(people.owner))[0]).toMatchObject({ readSeq: 1, mentions: 0 })
      const read = await call(env, `/v2/chats/${chat}/read`, {
        token: people.writer,
        body: { seq: 1 },
      })
      expect(read.status).toBe(200)
      at(203_000)
      await fire(logs.of(chat))
      expect((await list(people.writer))[0]).toMatchObject({ readSeq: 1, mentions: 0 })
      await call(env, `/v2/chats/${chat}/read`, { token: people.writer, body: { seq: 0 } })
      await call(env, `/v2/chats/${chat}/read`, {
        token: people.writer,
        body: { seq: 0, back: true },
      })
      at(205_000)
      await fire(logs.of(chat))
      expect((await list(people.writer))[0]).toMatchObject({ readSeq: 0 })
    })
    test('a reply calls whoever it answers, and @everyone calls everybody', async () => {
      const chat = await chatOfOwner()
      const top = postOf('question')
      await send(people.writer, chat, top)
      await send(people.owner, chat, postOf('answer', { parent: top.message }))
      await send(people.linkWriter, chat, postOf('all of you', { mentions: ['everyone'] }))
      at(201_000)
      await fire(logs.of(chat))
      expect((await list(people.writer))[0]).toMatchObject({ mentions: 2 })
      expect((await list(people.reader))[0]).toMatchObject({ mentions: 1 })
      expect((await list(people.linkWriter))[0]).toMatchObject({ mentions: 0 })
    })
    test('@everyone and @here call everybody when they are the first thing a cold chat hears (#459)', async () => {
      const chat = await chatOfOwner()
      ;(logs.of(chat).log as unknown as { reachers: unknown }).reachers = null
      await send(people.owner, chat, postOf('all of you', { mentions: ['everyone'] }))
      at(201_000)
      await fire(logs.of(chat))
      expect((await list(people.writer))[0]).toMatchObject({ mentions: 1 })
      expect((await list(people.linkReader))[0]).toMatchObject({ mentions: 1 })
      ;(logs.of(chat).log as unknown as { reachers: unknown }).reachers = null
      at(202_000)
      await send(people.owner, chat, postOf('who is about', { mentions: ['here'] }))
      at(203_000)
      await fire(logs.of(chat))
      expect((await list(people.reader))[0]).toMatchObject({ mentions: 2 })
    })
    test('people with no socket open are poked through their hub, two seconds apart', async () => {
      const chat = await chatOfOwner()
      await socketOf('owner', chat)
      running.asked.length = 0
      const asks = () => running.asked.filter((one) => one.ask === 'chat')
      await send(people.owner, chat, postOf('first', { mentions: [`user:${ids.writer}`] }))
      expect(
        asks()
          .map((one) => one.id)
          .sort(),
      ).toEqual([ids.writer, ids.reader, ids.linkWriter, ids.linkReader].sort())
      expect(
        asks()
          .find((one) => one.id === ids.writer)
          ?.headers.get('x-orden-mention'),
      ).toBe('yes')
      expect(
        asks()
          .find((one) => one.id === ids.reader)
          ?.headers.get('x-orden-mention'),
      ).toBe('no')
      running.asked.length = 0
      at(200_500)
      await send(people.owner, chat, postOf('second'))
      at(201_000)
      await send(people.owner, chat, postOf('third'))
      expect(asks()).toEqual([])
      at(202_000)
      await fire(logs.of(chat))
      const coalesced = asks().filter((one) => one.id === ids.writer)
      expect(coalesced).toHaveLength(1)
      expect(coalesced[0]?.headers.get('x-orden-seq')).toBe('3')
    })
    test('a hub tells every device of the account, with no words', async () => {
      const chat = await chatOfOwner()
      const device = connect(running.of(ids.writer).hub, {
        device: 'device-laptop',
        who: ids.writer,
      })
      await send(people.owner, chat, postOf('secret words'))
      expect(device.take()).toEqual([
        { t: 'chat', chat, seq: 1, at: T0 + 200_000, by: `user:${ids.owner}`, mention: false },
      ])
    })
  })
  describe('scheduled', () => {
    test('a post held for its time goes as its author then, and can be taken back before', async () => {
      const chat = await chatOfOwner()
      const later = postOf('good morning')
      const kept = { kind: 'schedule', id: id(), sendAt: T0 + 260_000, post: later }
      expect((await send(people.writer, chat, kept)).results[0]).toEqual({
        id: kept.id,
        seq: 0,
        at: T0 + 260_000,
      })
      const listed = await call<{ scheduled: { id: string }[] }>(env, `/v2/chats/${chat}/scheduled`, {
        token: people.writer,
      })
      expect(listed.json.scheduled.map((one) => one.id)).toEqual([kept.id])
      expect((await events(people.owner, chat)).events).toEqual([])
      expect(logs.of(chat).state.alarm).toBe(T0 + 260_000)
      at(260_000)
      await fire(logs.of(chat))
      expect((await events(people.owner, chat)).events).toMatchObject([{ id: later.id, author: `user:${ids.writer}` }])
      const another = postOf('never mind')
      await send(people.writer, chat, {
        kind: 'schedule',
        id: id(),
        sendAt: T0 + 900_000,
        post: another,
      })
      const taken = await send(people.writer, chat, {
        kind: 'delete',
        id: id(),
        target: another.message,
      })
      expect(taken.results[0]).toMatchObject({ seq: 0 })
      const left = await call<{ scheduled: unknown[] }>(env, `/v2/chats/${chat}/scheduled`, {
        token: people.writer,
      })
      expect(left.json.scheduled).toEqual([])
    })
    test('held again under the same message it is changed, not doubled, and sent now it leaves nothing held', async () => {
      const chat = await chatOfOwner()
      const first = postOf('good morning')
      await send(people.writer, chat, { kind: 'schedule', id: id(), sendAt: T0 + 300_000, post: first })
      const changed = { ...first, id: id(), body: 'good evening' }
      const again = { kind: 'schedule', id: id(), sendAt: T0 + 500_000, post: changed }
      expect((await send(people.writer, chat, again)).results[0]).toEqual({ id: again.id, seq: 0, at: T0 + 500_000 })
      expect(
        (
          await send(people.owner, chat, {
            kind: 'schedule',
            id: id(),
            sendAt: T0 + 400_000,
            post: postOf('x', { message: first.message }),
          })
        ).results[0],
      ).toMatchObject({ refused: 'invalid' })
      const listed = await call<{ scheduled: { id: string; sendAt: number; post: { body: string } }[] }>(
        env,
        `/v2/chats/${chat}/scheduled`,
        { token: people.writer },
      )
      expect(listed.json.scheduled).toMatchObject([
        { id: again.id, sendAt: T0 + 500_000, post: { body: 'good evening' } },
      ])
      expect(logs.of(chat).state.alarm).toBe(T0 + 500_000)
      at(300_000)
      await fire(logs.of(chat))
      expect((await events(people.owner, chat)).events).toEqual([])
      const later = postOf('see you')
      await send(people.writer, chat, { kind: 'schedule', id: id(), sendAt: T0 + 900_000, post: later })
      await send(people.writer, chat, { ...later, id: id(), body: 'see you now' })
      at(500_000)
      await fire(logs.of(chat))
      at(900_000)
      await fire(logs.of(chat))
      expect((await events(people.owner, chat)).events).toMatchObject([
        { message: later.message, body: 'see you now' },
        { message: first.message, body: 'good evening' },
      ])
      expect(logs.of(chat).state.db.prepare('select * from scheduled').all()).toEqual([])
    })
    test('one whose author lost the space stays, refused', async () => {
      const chat = await chatOfOwner()
      const later = postOf('from the past')
      await send(people.writer, chat, {
        kind: 'schedule',
        id: id(),
        sendAt: T0 + 260_000,
        post: later,
      })
      await call(env, `/v1/spaces/${spaceId}/share/members/writer@example.com`, {
        method: 'DELETE',
        token: people.owner,
      })
      at(260_000)
      await fire(logs.of(chat))
      expect((await events(people.owner, chat)).events).toEqual([])
      expect(logs.of(chat).state.db.prepare('select refused from scheduled').get()).toEqual({
        refused: 'role',
      })
    })
    test('one the database could not check a moment is kept for the next alarm', async () => {
      const chat = await chatOfOwner()
      const hash = 'a'.repeat(64)
      env.db
        .prepare("insert into blobs (hash, user_id, size, type, created_at) values (?, ?, 4, 'image/png', 1)")
        .run(hash, ids.writer)
      const later = postOf('the figure', {
        files: [{ hash, name: 'figure.png', size: 4, type: 'image/png' }],
      })
      await send(people.writer, chat, {
        kind: 'schedule',
        id: id(),
        sendAt: T0 + 260_000,
        post: later,
      })
      at(260_000)
      env.justBefore(/select distinct hash from blobs/, () => {
        throw new Error('D1 is not answering')
      })
      await fire(logs.of(chat))
      expect((await events(people.owner, chat)).events).toEqual([])
      at(260_000 + 30_000)
      await fire(logs.of(chat))
      expect((await events(people.owner, chat)).events).toMatchObject([{ id: later.id }])
    })
    test('one that keeps throwing is tried again later, and the others still go', async () => {
      const chat = await chatOfOwner()
      const hash = 'a'.repeat(64)
      env.db
        .prepare("insert into blobs (hash, user_id, size, type, created_at) values (?, ?, 4, 'image/png', 1)")
        .run(hash, ids.writer)
      const stuck = postOf('the figure', {
        files: [{ hash, name: 'figure.png', size: 4, type: 'image/png' }],
      })
      const fine = postOf('good morning')
      await send(people.writer, chat, {
        kind: 'schedule',
        id: id(),
        sendAt: T0 + 260_000,
        post: stuck,
      })
      await send(people.owner, chat, {
        kind: 'schedule',
        id: id(),
        sendAt: T0 + 261_000,
        post: fine,
      })
      let down = true
      const failing = () =>
        env.justBefore(/select distinct hash from blobs/, () => {
          if (!down) return
          failing()
          throw new Error('D1 is not answering')
        })
      failing()
      at(262_000)
      await fire(logs.of(chat))
      expect((await events(people.owner, chat)).events).toMatchObject([{ id: fine.id }])
      expect(await fire(logs.of(chat))).toBe(true)
      expect(logs.of(chat).state.alarm).toBeGreaterThan(Date.now())
      expect(await fire(logs.of(chat))).toBe(false)
      down = false
      at(262_000 + 3_600_000)
      await fire(logs.of(chat))
      expect((await events(people.owner, chat)).events).toMatchObject([{ id: fine.id }, { id: stuck.id }])
      expect(logs.of(chat).state.db.prepare('select * from scheduled_tries').all()).toEqual([])
    })
  })
  describe('search', () => {
    test('words as prefixes and modifiers, in one chat and across them, newest first', async () => {
      await call(env, '/v1/me', { method: 'PATCH', token: people.writer, body: { name: 'Lucile' } })
      const thesis = await chatOfOwner()
      const other = await chatOfOwner()
      await send(people.owner, thesis, postOf('the figures look off on page four'))
      await send(people.writer, thesis, postOf('reading it tonight https://example.org'))
      at(200_500)
      await send(people.owner, other, postOf('figure it out tonight'))
      const find = async (chat: string, q: string, token = people.reader) =>
        (
          await call<{ hits: { body: string }[] }>(env, `/v2/chats/${chat}/search?q=${encodeURIComponent(q)}`, {
            token,
          })
        ).json.hits.map((hit) => hit.body)
      expect(await find(thesis, 'fig')).toEqual(['the figures look off on page four'])
      expect(await find(thesis, 'from:@Lucile')).toEqual(['reading it tonight https://example.org'])
      expect(await find(thesis, 'has:link')).toEqual(['reading it tonight https://example.org'])
      expect(await find(thesis, 'tonight -reading')).toEqual([])
      const across = await call<{ hits: { chat: string; message: { body: string } }[] }>(
        env,
        '/v2/chats/search?q=tonight',
        { token: people.linkReader },
      )
      expect(across.json.hits.map((hit) => hit.chat)).toEqual([other, thesis])
      const outside = await call<{ hits: unknown[] }>(env, '/v2/chats/search?q=tonight', {
        token: people.stranger,
      })
      expect(outside.json.hits).toEqual([])
    })
    test('an edited message is found by its new words and not its old', async () => {
      const chat = await chatOfOwner()
      const post = postOf('draft wording')
      await send(people.owner, chat, post)
      await send(people.owner, chat, {
        kind: 'edit',
        id: id(),
        target: post.message,
        body: 'final text',
      })
      const count = async (q: string) =>
        (
          await call<{ hits: unknown[] }>(env, `/v2/chats/${chat}/search?q=${q}`, {
            token: people.owner,
          })
        ).json.hits.length
      expect(await count('draft')).toBe(0)
      expect(await count('final')).toBe(1)
    })
  })
  describe('files', () => {
    async function upload(token: string, bytes: Uint8Array): Promise<string> {
      const digest = await crypto.subtle.digest('SHA-256', bytes)
      const hash = [...new Uint8Array(digest)].map((one) => one.toString(16).padStart(2, '0')).join('')
      const put = await call(env, `/v2/blobs/${hash}`, {
        method: 'PUT',
        token,
        raw: bytes,
        headers: { 'content-type': 'image/png' },
      })
      expect(put.status).toBeLessThan(300)
      return hash
    }
    const file = (hash: string) => ({ hash, name: 'figure.png', size: 4, type: 'image/png' })
    test('are named only once their bytes are there, and fetched by members alone', async () => {
      const chat = await chatOfOwner()
      const refused = await send(people.writer, chat, postOf('look', { files: [file('f'.repeat(64))] }))
      expect(refused.results[0]).toMatchObject({ refused: 'invalid' })
      const hash = await upload(people.writer, new Uint8Array([1, 2, 3, 4]))
      const post = postOf('look', { files: [file(hash)] })
      expect((await send(people.writer, chat, post)).results[0]).toMatchObject({ seq: 1 })
      const read = await call(env, `/v2/chats/${chat}/files/${hash}`, { token: people.linkReader })
      expect(read.status).toBe(200)
      expect(read.text).toBe('\u0001\u0002\u0003\u0004')
      const outside = await call(env, `/v2/chats/${chat}/files/${hash}`, { token: people.stranger })
      expect(outside.status).toBe(404)
      await send(people.writer, chat, { kind: 'delete', id: id(), target: post.message })
      const gone = await call(env, `/v2/chats/${chat}/files/${hash}`, { token: people.owner })
      expect(gone.status).toBe(404)
    })
    test('an edit that takes a file off lets it go, unless another message names it', async () => {
      const chat = await chatOfOwner()
      const a = await upload(people.writer, new Uint8Array([1, 2, 3, 4]))
      const b = await upload(people.writer, new Uint8Array([5, 6, 7, 8]))
      const c = await upload(people.writer, new Uint8Array([9, 9, 9, 9]))
      const fetched = async (hash: string) =>
        (await call(env, `/v2/chats/${chat}/files/${hash}`, { token: people.reader })).status
      const post = postOf('look', { files: [file(a), file(c)] })
      await send(people.writer, chat, post, postOf('this one too', { files: [file(c)] }))
      const edit = (files?: unknown[]) => ({
        kind: 'edit',
        id: id(),
        target: post.message,
        body: 'look again',
        ...(files ? { files } : {}),
      })
      await send(people.writer, chat, edit([file(b)]))
      expect([await fetched(a), await fetched(b), await fetched(c)]).toEqual([404, 200, 200])
      await send(people.writer, chat, edit())
      expect(await fetched(b)).toBe(200)
      await send(people.writer, chat, { kind: 'delete', id: id(), target: post.message })
      expect([await fetched(b), await fetched(c)]).toEqual([404, 200])
      expect(env.db.prepare('select hash from chat_files where chat_id = ?').all(chat)).toEqual([{ hash: c }])
    })
    test('a link preview’s picture is fetched by the members, and goes with its message', async () => {
      const chat = await chatOfOwner()
      const picture = await upload(people.writer, new Uint8Array([7, 7, 7, 7]))
      const post = postOf('see https://example.com', {
        preview: { url: 'https://example.com', title: 'Example', picture },
      })
      expect((await send(people.writer, chat, post)).results[0]).toMatchObject({ seq: 1 })
      const fetched = async (token: string) => (await call(env, `/v2/chats/${chat}/files/${picture}`, { token })).status
      expect([await fetched(people.writer), await fetched(people.reader)]).toEqual([200, 200])
      expect(await fetched(people.stranger)).toBe(404)
      expect(env.db.prepare('select hash from chat_files where chat_id = ?').all(chat)).toEqual([{ hash: picture }])
      await send(people.writer, chat, { kind: 'delete', id: id(), target: post.message })
      expect(await fetched(people.reader)).toBe(404)
      expect(env.db.prepare('select hash from chat_files where chat_id = ?').all(chat)).toEqual([])
    })
    test('a file named with folders by an older device, and a preview titled like a path, are kept by their last part (lxorb/orden-issues#2210)', async () => {
      const chat = await chatOfOwner()
      const hash = await upload(people.writer, new Uint8Array([1, 2, 3, 6]))
      const picture = await upload(people.writer, new Uint8Array([7, 7, 7, 6]))
      const post = postOf('see https://example.com', {
        files: [{ ...file(hash), name: '../../a/b.pdf' }],
        preview: { url: 'https://example.com', title: 'x/../evil', picture },
      })
      expect((await send(people.writer, chat, post)).results[0]).toMatchObject({ seq: 1 })
      const names = env.db.prepare('select hash, name from chat_files where chat_id = ? order by name').all(chat)
      expect(names).toEqual([
        { hash, name: 'b.pdf' },
        { hash: picture, name: 'evil' },
      ])
      expect((await state(people.reader, chat)).messages[0]?.files.map((one) => one.name)).toEqual(['b.pdf'])
      expect((await send(people.writer, chat, post)).results[0]).toMatchObject({ seq: 1 })
    })
    test('a page of messages that no longer read still leads to the history before it (lxorb/orden-issues#2210)', async () => {
      const chat = await chatOfOwner()
      const posts = ['oldest', 'bad one', 'bad two', 'newest'].map((body) => postOf(body))
      await send(people.writer, chat, ...posts)
      const broken = posts
        .slice(1, 3)
        .map((one) => `'${one.message}'`)
        .join(', ')
      logs.of(chat).state.db.exec(`update messages set json = '{"broken":true}' where id in (${broken})`)
      const bodies: string[] = []
      let next: number | null = Number.MAX_SAFE_INTEGER
      while (next !== null) {
        const { json } = await call(env, `/v2/chats/${chat}/state?limit=2&before=${String(next)}`, {
          token: people.reader,
        })
        const page = statePageOf(json)
        if (!page) throw new Error(`not a state page: ${JSON.stringify(json)}`)
        bodies.push(...page.messages.map((one) => one.body))
        next = page.next
      }
      expect(bodies).toEqual(['newest', 'oldest'])
    })
    test('a post resent after its file name was kept with folders, before names were cleaned, is the same post (lxorb/orden-issues#2210)', async () => {
      const chat = await chatOfOwner()
      const hash = await upload(people.writer, new Uint8Array([1, 2, 3, 7]))
      const post = postOf('the picture', { files: [{ ...file(hash), name: 'a.png' }] })
      expect((await send(people.writer, chat, post)).results[0]).toMatchObject({ seq: 1 })
      logs
        .of(chat)
        .state.db.exec(
          `update events set body = replace(body, '"a.png"', '"pictures/a.png"') where message = '${post.message}'`,
        )
      const again = await send(people.writer, chat, { ...post, id: id() })
      expect(again.results[0]).not.toHaveProperty('refused')
    })
    test('a file is let go though another message says its hash in words', async () => {
      const chat = await chatOfOwner()
      const hash = await upload(people.writer, new Uint8Array([1, 2, 3, 5]))
      const post = postOf('private', { files: [file(hash)] })
      await send(people.writer, chat, post)
      await send(people.owner, chat, postOf(`keep ${hash}`))
      await send(people.writer, chat, { kind: 'delete', id: id(), target: post.message })
      const after = await call(env, `/v2/chats/${chat}/files/${hash}`, { token: people.owner })
      expect(after.status).toBe(404)
      expect(env.db.prepare('select hash from chat_files where chat_id = ?').all(chat)).toEqual([])
    })
    describe('that nothing names any more', () => {
      const BYTES = new Uint8Array([3, 1, 4, 1])
      const unused = () => env.db.prepare('select user_id, hash from unused_blobs order by user_id').all()
      const holders = (hash: string) =>
        env.db.prepare('select user_id from blobs where hash = ? order by user_id').all(hash)
      const served = (hash: string) => stored(env, hash)
      async function posted(chat: string, hash: string, token = people.writer) {
        const post = postOf('see', { files: [file(hash)] })
        await send(token, chat, post)
        return post
      }
      const deleted = (token: string, chat: string, message: string) =>
        send(token, chat, { kind: 'delete', id: id(), target: message })
      test('stops counting and being served, once a delete took the last message', async () => {
        const chat = await chatOfOwner()
        const hash = await upload(people.writer, BYTES)
        const post = await posted(chat, hash)
        expect(unused()).toEqual([])
        await deleted(people.writer, chat, post.message)
        expect(unused()).toEqual([{ user_id: ids.writer, hash }])
        expect(await sweepUnused(env, NIGHTLY, Date.now() + GRACE)).toBe(1)
        expect(holders(hash)).toEqual([])
        expect(await served(hash)).toBe(404)
      })
      test('and once the chat is erased, where the one who posted it alone holds it', async () => {
        const chat = await chatOfOwner()
        const hash = await upload(people.writer, BYTES)
        await posted(chat, hash)
        env.db.prepare('update chats set ended_at = 1 where id = ?').run(chat)
        expect(await sweepChats(env, T0)).toBe(1)
        expect(unused()).toEqual([{ user_id: ids.writer, hash }])
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(holders(hash)).toEqual([])
        expect(await served(hash)).toBe(404)
      })
      test('and once its whole space is purged, where the one who posted it alone holds it', async () => {
        const chat = await chatOfOwner()
        const hash = await upload(people.writer, BYTES)
        await posted(chat, hash)
        await call(env, `/v1/spaces/${spaceId}`, { method: 'DELETE', token: people.owner })
        await call(env, `/v1/trash/spaces/${spaceId}`, { method: 'DELETE', token: people.owner })
        expect(holders(hash)).toEqual([{ user_id: ids.writer }])
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(holders(hash)).toEqual([])
        expect(await served(hash)).toBe(404)
      })
      test('leaves a member who never posted it what they hold for a note not yet written', async () => {
        const chat = await chatOfOwner()
        const hash = await upload(people.owner, BYTES)
        await upload(people.writer, BYTES)
        const post = await posted(chat, hash)
        await deleted(people.writer, chat, post.message)
        expect(unused()).toEqual([{ user_id: ids.writer, hash }])
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(holders(hash)).toEqual([{ user_id: ids.owner }])
        expect(await served(hash)).toBe(200)
      })
      test('and an erase, which cannot say who posted it, notes nothing where two hold it', async () => {
        const chat = await chatOfOwner()
        const hash = await upload(people.owner, BYTES)
        await upload(people.writer, BYTES)
        await posted(chat, hash)
        env.db.prepare('update chats set ended_at = 1 where id = ?').run(chat)
        expect(await sweepChats(env, T0)).toBe(1)
        expect(unused()).toEqual([])
      })
      test('leaves alone an account outside the chat that holds the same bytes', async () => {
        const chat = await chatOfOwner()
        const hash = await upload(people.writer, BYTES)
        await upload(people.stranger, BYTES)
        const post = await posted(chat, hash)
        await deleted(people.writer, chat, post.message)
        expect(unused()).toEqual([{ user_id: ids.writer, hash }])
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(holders(hash)).toEqual([{ user_id: ids.stranger }])
        expect(await served(hash)).toBe(200)
      })
      test('and a member whose own note shows the same bytes keeps them', async () => {
        const chat = await chatOfOwner()
        const hash = await upload(people.owner, BYTES)
        await call(env, `/v1/spaces/${spaceId}/notes`, {
          token: people.owner,
          body: { path: 'Mine.md', content: `![](/i/${hash}.png)\n` },
        })
        const post = await posted(chat, hash, people.owner)
        await deleted(people.owner, chat, post.message)
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(holders(hash)).toEqual([{ user_id: ids.owner }])
        expect(await served(hash)).toBe(200)
      })
      test('and a version of a note showing them keeps them', async () => {
        const chat = await chatOfOwner()
        const hash = await upload(people.owner, BYTES)
        const made = await call(env, `/v1/spaces/${spaceId}/notes`, {
          token: people.owner,
          body: { path: 'Old.md', content: `![](/i/${hash}.png)\n` },
        })
        const note = made.json.note as { id: string; version: number }
        at(3_600_000)
        await call(env, `/v1/notes/${note.id}`, {
          method: 'PUT',
          token: people.owner,
          body: { content: 'no picture now\n', baseVersion: note.version },
        })
        expect(env.db.prepare('select count(*) as n from note_versions where note_id = ?').get(note.id)).toEqual({
          n: 2,
        })
        const post = await posted(chat, hash, people.owner)
        await deleted(people.owner, chat, post.message)
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(holders(hash)).toEqual([{ user_id: ids.owner }])
        expect(await served(hash)).toBe(200)
      })
      test('and more versions than a sweep reads leave it for later, not gone', async () => {
        const chat = await chatOfOwner()
        const hash = await upload(people.owner, BYTES)
        const made = await call(env, `/v1/spaces/${spaceId}/notes`, {
          token: people.owner,
          body: { path: 'Long.md', content: 'words\n' },
        })
        const insert = env.db.prepare("insert into note_versions (note_id, at, hash, size, by) values (?, ?, ?, 1, '')")
        for (let one = 0; one < 300; one++) {
          insert.run(made.json.note.id, one + 1, `version-${one}`)
        }
        const post = await posted(chat, hash, people.owner)
        await deleted(people.owner, chat, post.message)
        expect(await sweepUnused(env, NIGHTLY, Date.now() + GRACE)).toBe(0)
        expect(holders(hash)).toEqual([{ user_id: ids.owner }])
        expect(unused()).toEqual([{ user_id: ids.owner, hash }])
      })
      test('and another chat naming them keeps them, and its author’s right to them', async () => {
        const chat = await chatOfOwner()
        const other = (await makeChat()).json.chat
        const hash = await upload(people.writer, BYTES)
        const post = await posted(chat, hash)
        const there = await posted(other, hash)
        await deleted(people.writer, chat, post.message)
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect((await call(env, `/v2/chats/${other}/files/${hash}`, { token: people.reader })).status).toBe(200)
        expect(holders(hash)).toEqual([{ user_id: ids.writer }])
        const edited = await send(people.writer, other, {
          kind: 'edit',
          id: id(),
          target: there.message,
          body: 'look again',
          files: [file(hash)],
        })
        expect(edited.results[0]).toMatchObject({ seq: 2 })
      })
      const later = (hash: string) => ({
        kind: 'schedule',
        id: id(),
        sendAt: T0 + 3_600_000,
        post: postOf('later', { files: [file(hash)] }),
      })
      test.each([
        ['this chat', false],
        ['another chat', true],
      ])('and a post held for later in %s keeps them', async (_, elsewhere) => {
        const chat = await chatOfOwner()
        const other = elsewhere ? (await makeChat()).json.chat : chat
        const hash = await upload(people.writer, BYTES)
        const post = await posted(chat, hash)
        await send(people.writer, other, later(hash))
        await deleted(people.writer, chat, post.message)
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(holders(hash)).toEqual([{ user_id: ids.writer }])
        expect(await served(hash)).toBe(200)
      })
      test('and let go of once that post is taken back', async () => {
        const chat = await chatOfOwner()
        const other = (await makeChat()).json.chat
        const hash = await upload(people.writer, BYTES)
        const post = await posted(chat, hash)
        const held = later(hash)
        await send(people.writer, other, held)
        await deleted(people.writer, chat, post.message)
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(holders(hash)).toEqual([{ user_id: ids.writer }])
        expect(unused()).toEqual([])
        await deleted(people.writer, other, held.post.message)
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(holders(hash)).toEqual([])
      })
      test('and let go of once the post that held it is held without it', async () => {
        const chat = await chatOfOwner()
        const other = (await makeChat()).json.chat
        const hash = await upload(people.writer, BYTES)
        const post = await posted(chat, hash)
        const held = later(hash)
        await send(people.writer, other, held)
        await deleted(people.writer, chat, post.message)
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(unused()).toEqual([])
        await send(people.writer, other, {
          ...held,
          id: id(),
          post: { ...held.post, files: [] },
        })
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(holders(hash)).toEqual([])
      })
      test('and so does one that was refused, which its author can still see', async () => {
        const chat = await chatOfOwner()
        const other = (await makeChat()).json.chat
        const hash = await upload(people.writer, BYTES)
        const post = await posted(chat, hash)
        await send(people.writer, other, later(hash))
        logs.of(other).state.db.prepare("update scheduled set refused = 'nope'").run()
        await deleted(people.writer, chat, post.message)
        await sweepUnused(env, NIGHTLY, Date.now() + GRACE)
        expect(holders(hash)).toEqual([{ user_id: ids.writer }])
      })
      test('and a chat that cannot be asked leaves them for later', async () => {
        const chat = await chatOfOwner()
        const hash = await upload(people.writer, BYTES)
        const post = await posted(chat, hash)
        await deleted(people.writer, chat, post.message)
        const held = env.CHATS
        Reflect.deleteProperty(env, 'CHATS')
        expect(await sweepUnused(env, NIGHTLY, Date.now() + GRACE)).toBe(0)
        Object.assign(env, { CHATS: held })
        expect(holders(hash)).toEqual([{ user_id: ids.writer }])
        expect(unused()).toEqual([{ user_id: ids.writer, hash }])
      })
    })
    test('a guest holds no blobs, so attaches none', async () => {
      const chat = await chatOfOwner()
      const visitor = await pointerGuest(chat)
      const hash = await upload(people.owner, new Uint8Array([9]))
      expect((await send(visitor.token, chat, postOf('hello'))).results[0]).toMatchObject({ seq: expect.any(Number) })
      expect((await send(visitor.token, chat, postOf('mine now', { files: [file(hash)] }))).results[0]).toMatchObject({
        refused: 'invalid',
      })
    })
  })
  describe('deleted by its id', () => {
    const remove = (token: string, chat: string) => call(env, `/v2/chats/${chat}`, { method: 'DELETE', token })
    test('leaves the list, whether its pointer arrived or not, and tells the members', async () => {
      const unlinked = await chatOfOwner()
      const linked = await chatOfOwner()
      await chatFile('Thesis.chat', chatText({ v: 1, chat: linked }))
      const device = connect(running.of(ids.reader).hub, { device: 'device-phone', who: ids.reader })
      const laptop = connect(running.of(ids.owner).hub, { device: 'device-owner-laptop', who: ids.owner })
      expect((await remove(people.writer, unlinked)).status).toBe(204)
      expect((await remove(people.owner, linked)).status).toBe(204)
      for (const token of [people.owner, people.writer, people.reader]) expect(await list(token)).toEqual([])
      expect(device.take().map((one) => (one as { chat?: string }).chat)).toEqual([unlinked, linked])
      expect(laptop.take().map((one) => (one as { chat?: string }).chat)).toEqual([unlinked, linked])
      expect((await call(env, `/v2/chats/${linked}/events`, { token: people.owner })).status).toBe(404)
    })
    test('again is still done, and a chat nobody knows is not found', async () => {
      const chat = await chatOfOwner()
      expect((await remove(people.owner, chat)).status).toBe(204)
      expect((await remove(people.owner, chat)).status).toBe(204)
      expect((await remove(people.owner, 'c_00000000000000000000000000000000')).status).toBe(404)
      expect((await remove(people.stranger, chat)).status).toBe(404)
    })
    test('is for those who may write in its space, and not for one handed the pointer alone', async () => {
      const chat = await chatOfOwner()
      const secret = await chatOfOwner()
      const file = await chatFile('Private.chat', chatText({ v: 1, chat: secret }))
      await call(env, `/v1/spaces/${spaceId}/share/invite?item=${file}`, {
        token: people.owner,
        body: { email: 'stranger@example.com', role: 'write' },
      })
      expect((await remove(people.reader, chat)).status).toBe(403)
      expect((await remove(people.linkReader, chat)).status).toBe(403)
      expect((await remove(people.stranger, secret)).status).toBe(403)
      expect((await list(people.owner)).map((one) => one.id).sort()).toEqual([chat, secret].sort())
      expect((await remove(people.linkWriter, chat)).status).toBe(204)
    })
    test('comes back with its pointer put back from Recently deleted', async () => {
      const chat = await chatOfOwner()
      const file = await chatFile('Thesis.chat', chatText({ v: 1, chat }))
      await send(people.owner, chat, postOf('kept'))
      await call(env, `/v1/notes/${file}`, { method: 'DELETE', token: people.owner })
      await remove(people.owner, chat)
      expect(await list(people.owner)).toEqual([])
      const back = await call(env, `/v1/trash/notes/${file}/restore`, { method: 'POST', token: people.owner })
      expect(back.status).toBe(200)
      expect((await list(people.owner)).map((one) => one.id)).toEqual([chat])
      expect((await events(people.owner, chat)).events).toHaveLength(1)
    })
    test('ends a chat made a moment ago whose pointer is already in Recently deleted, or already purged', async () => {
      for (const purged of [false, true]) {
        const chat = await chatOfOwner()
        const file = await chatFile(`Quick ${String(purged)}.chat`, chatText({ v: 1, chat }))
        await call(env, `/v1/notes/${file}`, { method: 'DELETE', token: people.owner })
        if (purged) await call(env, `/v1/trash/notes/${file}`, { method: 'DELETE', token: people.owner })
        expect((await remove(people.owner, chat)).status, String(purged)).toBe(204)
        expect(env.db.prepare('select ended_at from chats where id = ?').get(chat), String(purged)).toEqual({
          ended_at: T0 + 200_000,
        })
      }
    })
    test('stays ended when its pointer arrives after it was deleted, and its undo still brings it back', async () => {
      const chat = await chatOfOwner()
      await remove(people.owner, chat)
      const file = await chatFile('Quick.chat', chatText({ v: 1, chat }))
      expect(await list(people.owner)).toEqual([])
      expect(env.db.prepare('select file_id, ended_at from chats where id = ?').get(chat)).toEqual({
        file_id: file,
        ended_at: T0 + 200_000,
      })
      await call(env, `/v1/notes/${file}`, { method: 'DELETE', token: people.owner })
      expect(await list(people.owner)).toEqual([])
      await call(env, `/v1/trash/notes/${file}/restore`, { method: 'POST', token: people.owner })
      expect((await list(people.owner)).map((one) => one.id)).toEqual([chat])
    })
    test('stays ended when its pointer is made and taken away in one go after it', async () => {
      const chat = await chatOfOwner()
      await remove(people.owner, chat)
      const file = await chatFile('Gone.chat', chatText({ v: 1, chat }))
      await call(env, `/v1/notes/${file}`, { method: 'DELETE', token: people.owner })
      expect(env.db.prepare('select ended_at from chats where id = ?').get(chat)).toEqual({ ended_at: T0 + 200_000 })
      expect(await list(people.owner)).toEqual([])
    })
  })
  describe('one whose pointer never came', () => {
    test('ends a week on, and neither a newer one nor one with a pointer does', async () => {
      const orphan = await chatOfOwner()
      const linked = await chatOfOwner()
      await chatFile('Thesis.chat', chatText({ v: 1, chat: linked }))
      at(6 * 86_400_000)
      const fresh = await chatOfOwner()
      await sweepChats(env, T0 + 8 * 86_400_000)
      const ended = env.db.prepare('select id from chats where ended_at is not null').all() as { id: string }[]
      expect(ended.map((one) => one.id)).toEqual([orphan])
      expect((await list(people.owner)).map((one) => one.id).sort()).toEqual([linked, fresh].sort())
    })
  })
  describe('its pointer, on sync v1', () => {
    test('a v1 account makes a chat, writes its pointer, posts and lists it', async () => {
      const chat = await chatOfOwner()
      const file = await chatFile('Thesis.chat', chatText({ v: 1, chat }))
      expect(env.db.prepare('select file_id from chats where id = ?').get(chat)).toEqual({
        file_id: file,
      })
      const feed = await call(env, `/v1/spaces/${spaceId}/changes`, { token: people.writer })
      expect(feed.json.notes.map((one) => one.path)).toContain('Thesis.chat')
      expect((await send(people.writer, chat, postOf('from v1'))).results[0]).toMatchObject({
        seq: 1,
      })
      expect((await list(people.writer)).map((one) => one.id)).toEqual([chat])
    })
    test('a pointer copied into another space reaches nothing for its people', async () => {
      const chat = await chatOfOwner()
      await chatFile('Thesis.chat', chatText({ v: 1, chat }))
      const elsewhere = (await call(env, '/v1/spaces', { token: people.stranger, body: { name: 'Mine' } })).json.space
        .id
      await chatsOn(env, people.stranger, elsewhere)
      const copy = await call(env, `/v1/spaces/${elsewhere}/notes`, {
        token: people.stranger,
        body: { path: 'Copied.chat', content: chatText({ v: 1, chat }) },
      })
      expect(copy.status).toBe(201)
      expect((await call(env, `/v2/chats/${chat}/events`, { token: people.stranger })).status).toBe(404)
      expect(await list(people.stranger)).toEqual([])
      expect(env.db.prepare('select file_id from chats where id = ?').get(chat)).not.toEqual({
        file_id: copy.json.note.id,
      })
    })
    test('a private chat is its pointer shared on its own', async () => {
      const team = await chatOfOwner()
      const secret = await chatOfOwner()
      const file = await chatFile('Private.chat', chatText({ v: 1, chat: secret }))
      await call(env, `/v1/spaces/${spaceId}/share/invite?item=${file}`, {
        token: people.owner,
        body: { email: 'stranger@example.com', role: 'write' },
      })
      expect((await list(people.stranger)).map((one) => [one.id, one.role])).toEqual([[secret, 'write']])
      expect((await send(people.stranger, secret, postOf('hi'))).results[0]).toMatchObject({
        seq: 1,
      })
      expect((await send(people.stranger, team, postOf('hi'))).status).toBe(404)
    })
    test('a pointer in Recently deleted is still the chat; purged, the chat ends a month on', async () => {
      const chat = await chatOfOwner()
      const file = await chatFile('Thesis.chat', chatText({ v: 1, chat }))
      await send(people.owner, chat, postOf('kept'))
      await call(env, `/v1/notes/${file}`, { method: 'DELETE', token: people.owner })
      expect((await events(people.owner, chat)).events).toHaveLength(1)
      expect(await list(people.owner)).toEqual([])
      expect(await list(people.writer)).toEqual([])
      env.db.prepare('delete from notes where id = ?').run(file)
      await sweepChats(env, T0 + 300_000)
      expect(await list(people.owner)).toEqual([])
      expect(await sweepChats(env, T0 + 300_000 + 29 * 86_400_000)).toBe(0)
      expect(await sweepChats(env, T0 + 300_000 + 31 * 86_400_000)).toBe(1)
      expect(env.db.prepare('select count(*) as n from chats').get()).toEqual({ n: 0 })
      await sweepLeftovers(env)
      expect(env.db.prepare('select count(*) as n from leftovers').get()).toEqual({ n: 0 })
      const tables = logs
        .of(chat)
        .state.db.prepare("select count(*) as n from sqlite_master where type = 'table'")
        .get()
      expect(tables).toEqual({ n: 0 })
    })
    test('a pointer put back from Recently deleted lists its chat again, as it was', async () => {
      const chat = await chatOfOwner()
      const file = await chatFile('Thesis.chat', chatText({ v: 1, chat }))
      await send(people.owner, chat, postOf('kept'))
      await call(env, `/v1/notes/${file}`, { method: 'DELETE', token: people.owner })
      expect(await list(people.owner)).toEqual([])
      const back = await call(env, `/v1/trash/notes/${file}/restore`, {
        method: 'POST',
        token: people.owner,
      })
      expect(back.status).toBe(200)
      expect((await list(people.owner)).map((one) => one.id)).toEqual([chat])
      expect((await events(people.owner, chat)).events).toHaveLength(1)
    })
    test('a pointer is never a room', async () => {
      const chat = await chatOfOwner()
      const file = await chatFile('Thesis.chat', chatText({ v: 1, chat }))
      const knock = await call(env, `/rooms/${file}`, {
        headers: { upgrade: 'websocket', 'sec-websocket-protocol': `${subprotocol(people.owner)}, orden.closes` },
      })
      expect(knock.shut?.code).toBe(4404)
    })
  })
  describe('Move to space', () => {
    test('takes the history along and changes who reaches it', async () => {
      const chat = await chatOfOwner()
      await send(people.writer, chat, postOf('before the move'))
      const writer = await socketOf('writer', chat)
      const elsewhere = (await call(env, '/v1/spaces', { token: people.owner, body: { name: 'Private' } })).json.space
        .id
      await chatsOn(env, people.owner, elsewhere)
      const refused = await call(env, `/v2/chats/${chat}`, {
        method: 'PATCH',
        token: people.writer,
        body: { space: elsewhere },
      })
      expect(refused.status).toBe(404)
      const moved = await call(env, `/v2/chats/${chat}`, {
        method: 'PATCH',
        token: people.owner,
        body: { space: elsewhere },
      })
      expect(moved.status).toBe(200)
      expect(writer.closed).toBe(true)
      expect((await call(env, `/v2/chats/${chat}/events`, { token: people.writer })).status).toBe(404)
      expect((await events(people.owner, chat)).events).toHaveLength(1)
      expect((await list(people.owner)).map((one) => one.space)).toEqual([elsewhere])
    })
    test('somebody handed only the pointer cannot take the chat into their own space', async () => {
      const chat = await chatOfOwner()
      const file = await chatFile('Private.chat', chatText({ v: 1, chat }))
      await call(env, `/v1/spaces/${spaceId}/share/invite?item=${file}`, {
        token: people.owner,
        body: { email: 'stranger@example.com', role: 'write' },
      })
      await send(people.owner, chat, postOf('between us'))
      const theirs = (await call(env, '/v1/spaces', { token: people.stranger, body: { name: 'Mine' } })).json.space.id
      await chatsOn(env, people.stranger, theirs)
      const moved = await call(env, `/v2/chats/${chat}`, {
        method: 'PATCH',
        token: people.stranger,
        body: { space: theirs },
      })
      expect(moved.status).toBe(403)
      expect(env.db.prepare('select space_id from chats where id = ?').get(chat)).toEqual({
        space_id: spaceId,
      })
      expect((await events(people.owner, chat)).events).toHaveLength(1)
    })
    test('a writer moves it between the owner’s spaces, never out of them', async () => {
      const chat = await chatOfOwner()
      const theirs = (await call(env, '/v1/spaces', { token: people.writer, body: { name: 'Mine' } })).json.space.id
      await chatsOn(env, people.writer, theirs)
      const refused = await call(env, `/v2/chats/${chat}`, {
        method: 'PATCH',
        token: people.writer,
        body: { space: theirs },
      })
      expect(refused.status).toBe(403)
      expect((await list(people.owner)).map((one) => one.space)).toEqual([spaceId])
      const next = (await call(env, '/v1/spaces', { token: people.owner, body: { name: 'Next' } })).json.space.id
      await chatsOn(env, people.owner, next)
      await call(env, `/v1/spaces/${next}/share/invite`, {
        token: people.owner,
        body: { email: 'writer@example.com', role: 'write' },
      })
      const moved = await call(env, `/v2/chats/${chat}`, {
        method: 'PATCH',
        token: people.writer,
        body: { space: next },
      })
      expect(moved.status).toBe(200)
      expect((await list(people.owner)).map((one) => one.space)).toEqual([next])
    })
  })
  describe('categories', () => {
    async function category(token: string, name: string, space = spaceId) {
      return await call<{ category: { id: string; space: string; name: string; place: number } }>(
        env,
        '/v2/chats/categories',
        { token, body: { space, name } },
      )
    }
    async function listedWith(token: string) {
      const { json } = await call<{
        chats: { id: string; category?: string | null; place?: number | null }[]
        categories: { id: string; name: string; place: number }[]
      }>(env, '/v2/chats', { token })
      return json
    }
    test('writers of the whole space make, rename and order them; readers and strangers cannot', async () => {
      const first = await category(people.writer, '  Projects  ')
      expect(first.status).toBe(201)
      expect(first.json.category).toMatchObject({ space: spaceId, name: 'Projects', place: 1 })
      expect((await category(people.linkWriter, 'Guests')).status).toBe(201)
      expect((await category(people.reader, 'No')).status).toBe(403)
      expect((await category(people.linkReader, 'No')).status).toBe(403)
      expect((await category(people.stranger, 'No')).status).toBe(404)
      expect((await category(people.owner, '   ')).status).toBe(400)
      const id = first.json.category.id
      const renamed = await call(env, `/v2/chats/categories/${id}`, {
        method: 'PATCH',
        token: people.owner,
        body: { name: 'Work', place: 5 },
      })
      expect(renamed.status).toBe(200)
      expect(
        (
          await call(env, `/v2/chats/categories/${id}`, {
            method: 'PATCH',
            token: people.reader,
            body: { name: 'Mine' },
          })
        ).status,
      ).toBe(403)
      for (const token of [people.reader, people.linkReader]) {
        expect((await listedWith(token)).categories.map((one) => [one.name, one.place])).toEqual([
          ['Guests', 2],
          ['Work', 5],
        ])
      }
      expect((await listedWith(people.stranger)).categories).toEqual([])
    })
    test('a chat is filed into one of its own space, and a deleted category lets its chats out', async () => {
      const chat = await chatOfOwner()
      const id = (await category(people.owner, 'Projects')).json.category.id
      const elsewhere = (await call(env, '/v1/spaces', { token: people.owner, body: { name: 'Other' } })).json.space.id
      await chatsOn(env, people.owner, elsewhere)
      const foreign = (await category(people.owner, 'There', elsewhere)).json.category.id
      const file = (token: string, category: string | null, place: number | null = null) =>
        call(env, `/v2/chats/${chat}`, { method: 'PATCH', token, body: { category, place } })
      expect((await file(people.reader, id)).status).toBe(403)
      expect((await file(people.owner, foreign)).status).toBe(404)
      expect((await file(people.writer, id, 2)).status).toBe(200)
      expect((await listedWith(people.reader)).chats).toEqual([expect.objectContaining({ category: id, place: 2 })])
      expect((await call(env, `/v2/chats/categories/${id}`, { method: 'DELETE', token: people.reader })).status).toBe(
        403,
      )
      expect((await call(env, `/v2/chats/categories/${id}`, { method: 'DELETE', token: people.writer })).status).toBe(
        204,
      )
      const after = await listedWith(people.owner)
      expect(after.chats).toEqual([expect.objectContaining({ id: chat, category: null, place: null })])
      expect(after.categories.map((one) => one.name)).toEqual(['There'])
    })
    test('every change pokes everybody in the space through their hub', async () => {
      running.asked.length = 0
      const id = (await category(people.owner, 'Projects')).json.category.id
      const told = () =>
        running.asked
          .filter((one) => one.ask === 'chats')
          .map((one) => [one.id, one.headers.get('x-orden-space')])
          .sort()
      const everybody = [ids.owner, ids.writer, ids.reader, ids.linkWriter, ids.linkReader]
        .map((one) => [one, spaceId])
        .sort()
      expect(told()).toEqual(everybody)
      running.asked.length = 0
      await call(env, `/v2/chats/categories/${id}`, { method: 'DELETE', token: people.owner })
      expect(told()).toEqual(everybody)
    })
    test('moving a chat to another space takes it out of its category', async () => {
      const chat = await chatOfOwner()
      const id = (await category(people.owner, 'Projects')).json.category.id
      await call(env, `/v2/chats/${chat}`, { method: 'PATCH', token: people.owner, body: { category: id } })
      const elsewhere = (await call(env, '/v1/spaces', { token: people.owner, body: { name: 'Other' } })).json.space.id
      await chatsOn(env, people.owner, elsewhere)
      await call(env, `/v2/chats/${chat}`, { method: 'PATCH', token: people.owner, body: { space: elsewhere } })
      expect((await listedWith(people.owner)).chats).toEqual([expect.objectContaining({ id: chat, category: null })])
    })
  })
  describe('notifications', () => {
    test('what pings is the person’s per chat, and every device reads it back', async () => {
      const chat = await chatOfOwner()
      const set = await call<{ notify: string; mutedUntil: number }>(env, `/v2/chats/${chat}/me`, {
        method: 'PUT',
        token: people.reader,
        body: { notify: 'mentions', mutedUntil: T0 + 3_600_000 },
      })
      expect(set.json).toEqual({ notify: 'mentions', mutedUntil: T0 + 3_600_000 })
      await call(env, `/v2/chats/${chat}/me`, {
        method: 'PUT',
        token: people.reader,
        body: { mutedUntil: null },
      })
      expect((await list(people.reader))[0]).toMatchObject({ notify: 'mentions', mutedUntil: null })
      const wrong = await call(env, `/v2/chats/${chat}/me`, {
        method: 'PUT',
        token: people.reader,
        body: { notify: 'sometimes' },
      })
      expect(wrong.status).toBe(400)
    })
  })
  describe('the door', () => {
    test('lets in whoever reaches the chat, and says at what role', async () => {
      const chat = await chatOfOwner()
      const door = doorway()
      env.CHATS = door.ROOMS
      const knock = (token: string, closes = ', orden.closes') =>
        call(env, `/v2/chats/${chat}/socket`, {
          headers: {
            upgrade: 'websocket',
            'sec-websocket-protocol': `${subprotocol(token)}, orden.device.device-one${closes}`,
          },
        })
      for (const [who, role] of [
        ['owner', 'owner'],
        ['writer', 'write'],
        ['reader', 'read'],
        ['linkWriter', 'write'],
        ['linkReader', 'read'],
      ] as const) {
        expect((await knock(people[who])).status, who).toBe(200)
        const told = door.asked.at(-1)
        expect(told?.get('x-orden-role'), who).toBe(role)
        expect(told?.get('x-orden-chat-ask'), who).toBe('join')
        expect(told?.get('x-orden-space'), who).toBe(spaceId)
        expect(told?.get('x-orden-device'), who).toBe('device-one')
        expect(told?.get('x-orden-login'), who).toBe(await sha256(people[who]))
      }
      const stranger = await knock(people.stranger)
      expect(stranger.status).toBe(101)
      expect(stranger.shut?.code).toBe(4404)
      expect(stranger.headers.get('sec-websocket-protocol')).toBe('orden.device.device-one')
      expect((await knock('not-a-session')).shut).toEqual({ code: 4401, reason: 'sign in first', said: [] })
      expect((await knock(people.stranger, '')).status, 'an app that reads no close codes').toBe(404)
      expect((await knock('not-a-session', '')).shut?.code, 'it reads 4401 all the same').toBe(4401)
    })
  })
})
