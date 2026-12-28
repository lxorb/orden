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
import { call, chatsOn, type Reply, type ShareView, signIn, stored, type TestEnv, testEnv, pastGuest } from './harness'
import { connect, hubs } from './hub-fakes'
import { doorway } from './room'

const T0 = Date.UTC(2026, 9, 7, 12)
const A_DAY = 86_400_000
const at = (ms: number) => vi.setSystemTime(T0 + ms)
interface People {
  owner: string
  writer: string
  reader: string
  linkWriter: string
  linkReader: string
  stranger: string
}
type Key = keyof People
interface Visitor {
  token: string
}
const MEMBERS = ['owner', 'writer', 'reader', 'linkWriter', 'linkReader'] as const
const ROLES = [
  ['owner', 'owner'],
  ['writer', 'write'],
  ['reader', 'read'],
  ['linkWriter', 'write'],
  ['linkReader', 'read'],
] as const
let counter = 0
const id = (prefix = 'ev') => `${prefix}${String(++counter).padStart(8, '0')}`
const postOf = (body: string, extra: Record<string, unknown> = {}) => ({
  kind: 'post',
  id: id(),
  message: id('msg'),
  body,
  ...extra,
})
const about = (kind: string, target: string, extra: Record<string, unknown> = {}) => ({
  kind,
  id: id(),
  target,
  ...extra,
})
const remove = (target: string) => about('delete', target)
const edit = (target: string, body = 'changed', extra = {}) => about('edit', target, { body, ...extra })
const react = (target: string, on = true) => about('react', target, { emoji: '👍', on })
const vote = (target: string, answers: number[], extra = {}) => about('vote', target, { answers, ...extra })
const heldUntil = (ms: number, post: object) => ({ kind: 'schedule', id: id(), sendAt: T0 + ms, post })
const figure = (hash: string) => ({ hash, name: 'figure.png', size: 4, type: 'image/png' })
const placed = { seq: expect.any(Number) as number }
const settled = { seq: 0 }
describe('chats', () => {
  let env: TestEnv
  let logs: ReturnType<typeof chatLogs>
  let running: ReturnType<typeof hubs>
  let people: People
  let ids: Record<Key, string>
  let spaceId: string
  const user = (who: Key) => `user:${ids[who]}`
  const tokenOf = (who: Key | Visitor) => (typeof who === 'string' ? people[who] : who.token)
  function ask<T = Reply>(who: Key | Visitor, path: string, body?: object, method?: string) {
    return call<T>(env, path, { token: tokenOf(who), ...(body && { body }), ...(method && { method }) })
  }
  const makeChat = (who: Key | Visitor) =>
    ask<{ v: number; chat: string; error: string }>(who, '/v2/chats', { space: spaceId })
  const newChat = async () => (await makeChat('owner')).json.chat
  async function send(who: Key | Visitor, chat: string, ...events: unknown[]) {
    const answer = await ask(who, `/v2/chats/${chat}/events`, { events })
    return resultsOf(answer.json)?.results ?? []
  }
  const sent = async (who: Key | Visitor, chat: string, event: unknown) => (await send(who, chat, event))[0]
  const patch = (who: Key, chat: string, body: object) => ask(who, `/v2/chats/${chat}`, body, 'PATCH')
  async function list(who: Key | Visitor) {
    const { json } = await ask(who, '/v2/chats')
    const read = chatListOf(json)
    if (!read) throw new Error(`not a chat list: ${JSON.stringify(json)}`)
    return read.chats.map((one, at) => ({
      ...one,
      role: (json as unknown as { chats: { role: string }[] }).chats[at]?.role,
    }))
  }
  const listed = async (who: Key) => (await list(who)).map((one) => one.id)
  async function state(who: Key, chat: string, query = '') {
    const { json } = await ask(who, `/v2/chats/${chat}/state${query}`)
    const page = statePageOf(json)
    if (!page) throw new Error(`not a state page: ${JSON.stringify(json)}`)
    return page
  }
  const messages = async (chat: string) => (await state('owner', chat)).messages
  const reads = async (who: Key | Visitor, chat: string) => (await ask(who, `/v2/chats/${chat}/events`)).status
  async function events(chat: string) {
    const { json } = await ask('owner', `/v2/chats/${chat}/events`)
    const page = eventsPageOf(json)
    if (!page) throw new Error(`not an events page: ${JSON.stringify(json)}`)
    return page.events
  }
  const scheduled = async (chat: string) =>
    (
      await ask<{ scheduled: { id: string; sendAt: number; post: { body: string } }[] }>(
        'writer',
        `/v2/chats/${chat}/scheduled`,
      )
    ).json.scheduled
  function fireAt(ms: number, chat: string) {
    at(ms)
    return fire(logs.of(chat))
  }
  async function socketOf(who: Key, chat: string, since?: number, login?: string): Promise<ChatSocket> {
    const person = { id: ids[who], guest: false }
    const reached = await reachAs(env, person, chat)
    if (!reached) throw new Error(`${who} does not reach ${chat}`)
    return await open(
      logs.of(chat),
      { ...person, who: `user:${person.id}`, role: reached.role, device: `device-${who}` },
      { chat, space: reached.space },
      since,
      login,
    )
  }
  async function noteFile(path: string, content: string): Promise<string> {
    const made = await ask('owner', `/v1/spaces/${spaceId}/notes`, { path, content })
    if (made.status !== 201) throw new Error(made.text)
    return made.json.note.id
  }
  const pointer = (name: string, chat: string) => noteFile(`${name}.chat`, chatText({ v: 1, chat }))
  const deleteFile = (file: string) => ask('owner', `/v1/notes/${file}`, undefined, 'DELETE')
  const restoreFile = (file: string) => ask('owner', `/v1/trash/notes/${file}/restore`, undefined, 'POST')
  const handStranger = (file: string, role: 'read' | 'write') =>
    ask('owner', `/v1/spaces/${spaceId}/share/invite?item=${file}`, { email: 'stranger@example.com', role })
  const takeOutWriter = () =>
    ask('owner', `/v1/spaces/${spaceId}/share/members/writer@example.com`, undefined, 'DELETE')
  async function newSpace(who: Key): Promise<string> {
    const space = (await ask(who, '/v1/spaces', { name: 'Elsewhere' })).json.space.id
    await chatsOn(env, people[who], space)
    return space
  }
  async function linkTo(role: 'write' | 'read', item = ''): Promise<string> {
    const { json } = await call<ShareView>(env, `/v1/spaces/${spaceId}/share/link${item}`, {
      method: 'PUT',
      token: people.owner,
      body: { role, mode: 'open' },
    })
    return /\/join\/([a-f0-9]+)/.exec(json.link?.url ?? '')?.[1] ?? ''
  }
  async function linked(role: 'write' | 'read') {
    const link = await linkTo(role)
    const token = await signIn(env, `link${role}@example.com`)
    await call(env, `/v1/join/${link}`, { method: 'POST', token })
    return token
  }
  async function pointerGuest(chat: string): Promise<Visitor & { id: string; file: string }> {
    const file = await pointer(chat, chat)
    const link = await linkTo('write', `?item=${file}`)
    const walked = await call(env, `/v1/join/${link}`, { method: 'POST', body: { name: 'Ada' } })
    return { token: walked.json.token, id: walked.json.guest.id, file }
  }
  async function upload(who: Key, ...bytes: number[]): Promise<string> {
    const raw = new Uint8Array(bytes)
    const digest = await crypto.subtle.digest('SHA-256', raw)
    const hash = [...new Uint8Array(digest)].map((one) => one.toString(16).padStart(2, '0')).join('')
    const put = await call(env, `/v2/blobs/${hash}`, {
      method: 'PUT',
      token: people[who],
      raw,
      headers: { 'content-type': 'image/png' },
    })
    expect(put.status).toBeLessThan(300)
    return hash
  }
  const fetched = async (who: Key, chat: string, hash: string) =>
    (await ask(who, `/v2/chats/${chat}/files/${hash}`)).status
  const filesOf = (chat: string) => env.db.prepare('select hash from chat_files where chat_id = ?').all(chat)
  const rowOf = (chat: string) => env.db.prepare('select file_id, ended_at from chats where id = ?').get(chat)
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    at(0)
    env = testEnv()
    logs = chatLogs(env)
    env.CHATS = logs.CHATS
    running = hubs(env)
    env.HUB = running.HUB
    const owner = await signIn(env, 'owner@example.com')
    people = { owner, writer: '', reader: '', linkWriter: '', linkReader: '', stranger: '' }
    spaceId = (await ask('owner', '/v1/spaces', { name: 'Thesis' })).json.space.id
    await chatsOn(env, owner, spaceId)
    for (const [role, key, step] of [
      ['write', 'writer', 1],
      ['read', 'reader', 2],
    ] as const) {
      const email = `${key}@example.com`
      await ask('owner', `/v1/spaces/${spaceId}/share/invite`, { email, role })
      at(31_000 * step)
      people[key] = await signIn(env, email)
    }
    at(93_000)
    people.linkWriter = await linked('write')
    people.linkReader = await linked('read')
    at(124_000)
    people.stranger = await signIn(env, 'stranger@example.com')
    const idOf = async (who: Key) => (await ask(who, '/v1/me')).json.user.id
    ids = {
      owner: await idOf('owner'),
      writer: await idOf('writer'),
      reader: await idOf('reader'),
      linkWriter: await idOf('linkWriter'),
      linkReader: await idOf('linkReader'),
      stranger: await idOf('stranger'),
    }
    at(200_000)
  })
  afterEach(() => {
    vi.useRealTimers()
    env.close()
  })
  async function overlapping<A, B>(first: () => Promise<A>, second: () => Promise<B>): Promise<[A, B | undefined]> {
    let other: Promise<B> | undefined
    env.justBefore(/from chat_blocks where blocked/, () => {
      other = second()
    })
    return [await first(), await other]
  }
  describe('made and listed', () => {
    test('a writer makes one and is answered with its pointer; a reader cannot', async () => {
      const made = await makeChat('owner')
      expect(made.status).toBe(201)
      expect(made.json).toEqual({ v: 1, chat: expect.stringMatching(/^c_[0-9a-f]{32}$/) })
      for (const [who, status] of [
        ['writer', 201],
        ['linkWriter', 201],
        ['reader', 403],
        ['linkReader', 403],
        ['stranger', 404],
      ] as const) {
        expect((await makeChat(who)).status, who).toBe(status)
      }
    })
    test('everybody the space reaches lists it at their role, and nobody else', async () => {
      const chat = await newChat()
      for (const [who, role] of ROLES) {
        expect(
          (await list(who)).map((one) => [one.id, one.role, one.members]),
          who,
        ).toEqual([[chat, role, 5]])
      }
      expect(await list('stranger')).toEqual([])
      expect(await reads('stranger', chat)).toBe(404)
    })
    test('is listed by the name of its pointer file, wherever that lies, and by none before it has one', async () => {
      const bare = await newChat()
      const named = await newChat()
      const file = await pointer('Projects/Thesis talk', named)
      for (const who of ['reader', 'linkReader'] as const) {
        const names = new Map((await list(who)).map((one) => [one.id, [one.name, one.file]]))
        expect(names).toEqual(
          new Map([
            [bare, [undefined, undefined]],
            [named, ['Thesis talk', file]],
          ]),
        )
      }
    })
    test('its name goes to whoever may read its pointer and to nobody else', async () => {
      const named = await newChat()
      const file = await pointer('Private', named)
      await handStranger(await noteFile('Other.md', 'A note beside it\n'), 'read')
      expect(await list('stranger')).toEqual([])
      await handStranger(file, 'read')
      expect((await list('stranger')).map((one) => [one.id, one.name, one.file])).toEqual([[named, 'Private', file]])
      await deleteFile(file)
      expect(await listed('owner')).not.toContain(named)
    })
    test('its members are everybody the space reaches, by name and role, with no address', async () => {
      const { json } = await ask<{ members: { who: string; role: string }[] }>(
        'linkReader',
        `/v2/chats/${await newChat()}/members`,
      )
      expect(json.members.map((one) => one.who).sort()).toEqual(MEMBERS.map(user).sort())
      expect(json.members[0]).toMatchObject({ who: user('owner'), role: 'owner' })
      expect(JSON.stringify(json)).not.toContain('@example.com')
    })
  })
  describe('who may do what (4.6)', () => {
    test('writers post and readers are refused, however they came in', async () => {
      const chat = await newChat()
      const writers = ['owner', 'writer', 'linkWriter'] as const
      for (const who of writers) expect(await sent(who, chat, postOf('hello')), who).toMatchObject(placed)
      for (const who of ['reader', 'linkReader'] as const) {
        expect(await sent(who, chat, postOf('let me in')), who).toMatchObject({ refused: 'role' })
      }
      expect((await ask('stranger', `/v2/chats/${chat}/events`, { events: [postOf('hi')] })).status).toBe(404)
      expect((await events(chat)).map((one) => one.author)).toEqual(writers.map(user))
    })
    test('edits are the author’s; deletes the author’s or the owner’s', async () => {
      const chat = await newChat()
      const mine = postOf('owner words')
      const theirs = postOf('writer words')
      await send('owner', chat, mine)
      await send('writer', chat, theirs)
      expect(await sent('writer', chat, edit(mine.message))).toMatchObject({ refused: 'role' })
      expect(await sent('writer', chat, edit(theirs.message))).toMatchObject(placed)
      expect(await sent('writer', chat, remove(mine.message))).toMatchObject({ refused: 'role' })
      expect(await sent('owner', chat, remove(theirs.message))).toMatchObject(placed)
      expect(await sent('writer', chat, edit(theirs.message))).toMatchObject({ refused: 'gone' })
      const page = await state('reader', chat)
      expect(page.messages.map((one) => one.id)).toEqual([mine.message])
      expect(page.seq).toBe(4)
    })
    test('an edit keeps the earlier wording as history', async () => {
      const chat = await newChat()
      const post = postOf('first')
      await send('writer', chat, post)
      at(201_000)
      await send('writer', chat, edit(post.message, 'second'))
      expect(await messages(chat)).toMatchObject([
        { body: 'second', editedAt: T0 + 201_000, history: [{ body: 'first', at: T0 + 200_000 }] },
      ])
    })
    test('the owner decides who may post; writers set the topic', async () => {
      const chat = await newChat()
      expect((await patch('writer', chat, { posting: 'owner' })).json.error).toBe('role')
      expect((await patch('linkWriter', chat, { topic: 'Drafts' })).status).toBe(200)
      expect((await patch('linkReader', chat, { topic: 'Mine' })).json.error).toBe('role')
      expect((await patch('writer', chat, { topic: 'Chapters' })).status).toBe(200)
      expect((await patch('owner', chat, { posting: 'owner' })).status).toBe(200)
      expect(await sent('writer', chat, postOf('may I?'))).toMatchObject({ refused: 'posting' })
      expect(await sent('reader', chat, postOf('and I?'))).toMatchObject({ refused: 'role' })
      expect(await sent('owner', chat, postOf('announcement'))).toMatchObject(placed)
      await fireAt(202_000, chat)
      expect((await list('writer'))[0]?.meta).toEqual({ topic: 'Chapters', posting: 'owner', slowmode: 0 })
      expect((await state('writer', chat)).meta.topic).toBe('Chapters')
    })
    test('slowmode holds a writer, not the owner', async () => {
      const chat = await newChat()
      await patch('owner', chat, { slowmode: 30 })
      expect(await sent('writer', chat, postOf('one'))).toMatchObject(placed)
      expect(await sent('writer', chat, postOf('two'))).toMatchObject({ refused: 'slow' })
      expect(await send('owner', chat, postOf('a'), postOf('b'))).toMatchObject([placed, placed])
      at(231_000)
      expect(await sent('writer', chat, postOf('three'))).toMatchObject(placed)
    })
    test('ten posts in ten seconds is the most one person sends', async () => {
      const chat = await newChat()
      const results = await send('writer', chat, ...Array.from({ length: 11 }, (_, at) => postOf(`burst ${at}`)))
      expect(results.slice(0, 10).every((one) => 'seq' in one)).toBe(true)
      expect(results[10]).toMatchObject({ refused: 'rate' })
      at(211_000)
      expect(await sent('writer', chat, postOf('later'))).toMatchObject(placed)
    })
    test('a resend is the same event, answered with the place it already has', async () => {
      const chat = await newChat()
      const post = postOf('once')
      const first = await sent('writer', chat, post)
      at(205_000)
      expect(await sent('writer', chat, post)).toEqual(first)
      expect(await events(chat)).toHaveLength(1)
    })
    test('a body with an event that does not check is refused whole', async () => {
      const chat = await newChat()
      const bad = { events: [postOf('fine'), { kind: 'post', id: id() }] }
      expect((await ask('writer', `/v2/chats/${chat}/events`, bad)).status).toBe(400)
      expect(await events(chat)).toEqual([])
    })
    test('reactions and votes are sets per person, and a poll stops at its end', async () => {
      const chat = await newChat()
      const poll = postOf('', {
        poll: { question: 'When?', answers: ['Mon', 'Tue'], several: false, ends: T0 + 300_000 },
      })
      const it = poll.message
      await send('owner', chat, poll)
      await send('writer', chat, react(it), react(it), vote(it, [1]))
      await send('linkWriter', chat, react(it), vote(it, [0]))
      await send('writer', chat, react(it, false))
      expect(await sent('writer', chat, vote(it, [0, 1]))).toMatchObject({ refused: 'invalid' })
      expect(await sent('reader', chat, react(it))).toMatchObject({ refused: 'role' })
      const [message] = await messages(chat)
      expect(message?.reactions).toEqual({ '👍': [user('linkWriter')] })
      expect(message?.poll?.votes).toEqual({ [user('writer')]: [1], [user('linkWriter')]: [0] })
      at(400_000)
      expect(await sent('writer', chat, vote(it, [0]))).toMatchObject({ refused: 'gone' })
    })
    test('only its author closes a poll, and no vote counts after', async () => {
      const chat = await newChat()
      const poll = postOf('', { poll: { question: 'When?', answers: ['Mon', 'Tue'], several: true } })
      const it = poll.message
      await send('writer', chat, poll)
      await send('linkWriter', chat, vote(it, [0, 1]))
      expect(await sent('owner', chat, vote(it, [], { close: true }))).toMatchObject({ refused: 'role' })
      at(210_000)
      expect(await sent('writer', chat, vote(it, [1], { close: true }))).toMatchObject(placed)
      at(211_000)
      expect(await sent('owner', chat, vote(it, [0]))).toMatchObject({ refused: 'gone' })
      expect((await messages(chat))[0]?.poll).toMatchObject({
        ends: T0 + 210_000,
        votes: { [user('linkWriter')]: [0, 1], [user('writer')]: [1] },
      })
    })
    test('a reply moves its message’s count, and needs a message to answer that is still there', async () => {
      const chat = await newChat()
      const top = postOf('top')
      await send('owner', chat, top)
      expect(await sent('writer', chat, postOf('under', { parent: top.message }))).toMatchObject({ seq: 2 })
      expect((await messages(chat)).find((one) => one.id === top.message)?.replies).toBe(1)
      await send('owner', chat, remove(top.message))
      for (const extra of [{ parent: 'msg-missing' }, { parent: top.message }, { quote: top.message }]) {
        expect(await sent('writer', chat, postOf('too late', extra))).toMatchObject({ refused: 'gone' })
      }
    })
  })
  describe('a message its author took back', () => {
    test('a delete that comes before its post keeps the post off the log, sent again or not', async () => {
      const chat = await newChat()
      const post = postOf('never mind')
      const taken = remove(post.message)
      expect(await sent('writer', chat, taken)).toMatchObject(settled)
      expect(await sent('writer', chat, post)).toMatchObject(settled)
      expect(await send('writer', chat, post, taken)).toMatchObject([settled, settled])
      expect(await events(chat)).toEqual([])
      expect(await messages(chat)).toEqual([])
    })
    test('no order of a post, its delete and both sent again leaves the message, and none is refused', async () => {
      for (const who of ['writer', 'owner'] as const) {
        for (const order of ['PPDD', 'PDPD', 'PDDP', 'DPPD', 'DPDP', 'DDPP']) {
          const chat = await newChat()
          const post = postOf(`${who} ${order}`)
          const taken = remove(post.message)
          for (const step of order) {
            expect(await sent(who, chat, step === 'P' ? post : taken), `${who} ${order}`).toMatchObject(placed)
          }
          expect(
            (await messages(chat)).filter((one) => !one.deleted),
            `${who} ${order}`,
          ).toEqual([])
        }
      }
    })
    test('a delete stops only its sender’s post: another member’s delete of the id does not', async () => {
      const chat = await newChat()
      const post = postOf('mine')
      expect(await sent('linkWriter', chat, remove(post.message))).toMatchObject(settled)
      expect(await sent('writer', chat, post)).toMatchObject({ seq: 1 })
      expect(await sent('linkWriter', chat, remove(post.message))).toMatchObject({ refused: 'role' })
      expect((await messages(chat)).map((one) => one.body)).toEqual(['mine'])
    })
    test('a reader may take back nothing, and an event aimed at a message not here is gone before any right', async () => {
      const chat = await newChat()
      const post = postOf('still mine')
      expect(await sent('reader', chat, remove(post.message))).toMatchObject({ refused: 'role' })
      expect(await sent('writer', chat, post)).toMatchObject({ seq: 1 })
      for (const who of ['writer', 'reader'] as const) {
        expect(await sent(who, chat, edit('msg-missing')), who).toMatchObject({ refused: 'gone' })
      }
    })
    test('a delete that comes while its post is being placed takes the message back', async () => {
      const chat = await newChat()
      const post = postOf('racing')
      const taken = remove(post.message)
      expect(
        await overlapping(
          () => sent('writer', chat, post),
          () => sent('writer', chat, taken),
        ),
      ).toMatchObject([{ seq: 1 }, { seq: 2 }])
      expect((await messages(chat)).filter((one) => !one.deleted)).toEqual([])
    })
    test('a scheduled post taken back before it arrived, or while it is being held, is not held', async () => {
      const chat = await newChat()
      const early = postOf('tomorrow')
      await send('writer', chat, remove(early.message))
      expect(await sent('writer', chat, heldUntil(900_000, early))).toMatchObject(settled)
      const pictured = postOf('with a picture', { files: [figure(await upload('writer', 4, 3, 2, 1))] })
      expect(
        await overlapping(
          () => sent('writer', chat, heldUntil(900_000, pictured)),
          () => sent('writer', chat, remove(pictured.message)),
        ),
      ).toMatchObject([settled, settled])
      expect(await scheduled(chat)).toEqual([])
    })
    test('a scheduled post taken back while it is being placed is taken back, and not held again', async () => {
      const chat = await newChat()
      const later = postOf('at nine')
      await send('writer', chat, heldUntil(260_000, later))
      const [, answer] = await overlapping(
        () => fireAt(260_000, chat),
        () => sent('writer', chat, remove(later.message)),
      )
      expect(answer).toMatchObject(placed)
      expect((await messages(chat)).filter((one) => !one.deleted)).toEqual([])
      expect(await scheduled(chat)).toEqual([])
    })
    test('what the author sent about a message they took back is settled, arrived or not; another member’s is gone', async () => {
      for (const arrived of [false, true]) {
        const said = String(arrived)
        const chat = await newChat()
        const post = postOf('soon taken back')
        const it = post.message
        if (arrived) await send('writer', chat, post)
        await send('writer', chat, remove(it))
        const results = await send('writer', chat, react(it), edit(it), about('pin', it, { on: true }), remove(it))
        expect(results, said).toMatchObject([settled, settled, settled, settled])
        expect(await sent('linkWriter', chat, react(it)), said).toMatchObject({ refused: 'gone' })
        expect(
          (await events(chat)).map((one) => one.kind),
          said,
        ).toEqual(arrived ? ['post', 'delete'] : [])
      }
    })
  })
  describe('two posts of one message (lxorb/orden-issues#2179)', () => {
    test('one post sent twice at once is placed once, and both sends hear its place', async () => {
      const chat = await newChat()
      const post = postOf('twice')
      const once = () => sent('writer', chat, post)
      expect(await overlapping(once, once)).toMatchObject([{ seq: 1 }, { seq: 1 }])
      expect((await events(chat)).map((one) => one.id)).toEqual([post.id])
    })
    test('a second post of their own message is settled for the author, and refused for anyone else', async () => {
      for (const [who, told] of [
        ['writer', settled],
        ['linkWriter', { refused: 'invalid' }],
      ] as const) {
        const chat = await newChat()
        const first = postOf('now')
        const answers = await overlapping(
          () => sent('writer', chat, first),
          () => sent(who, chat, { ...first, id: id() }),
        )
        expect(answers, who).toMatchObject([{ seq: 1 }, told])
        expect(
          (await events(chat)).map((one) => one.id),
          who,
        ).toEqual([first.id])
      }
    })
    test('Send now of a scheduled post leaves one post and nothing held, whether it or the alarm comes first', async () => {
      for (const first of ['send now', 'alarm'] as const) {
        at(200_000)
        const chat = await newChat()
        const later = postOf('at nine')
        await send('writer', chat, heldUntil(260_000, later))
        const now = () => sent('writer', chat, { ...later, id: id() })
        const alarm = () => fireAt(260_000, chat)
        if (first === 'alarm') expect((await overlapping(alarm, now))[1], first).toMatchObject(settled)
        else expect((await overlapping(now, alarm))[0], first).toMatchObject({ seq: 1 })
        expect(
          (await events(chat)).map((one) => one.kind),
          first,
        ).toEqual(['post'])
        expect(await scheduled(chat), first).toEqual([])
      }
    })
    test('a second post of their own message in other words is refused, sent or scheduled, and the chat keeps the first', async () => {
      const chat = await newChat()
      const later = postOf('old words')
      await send('writer', chat, heldUntil(260_000, later))
      await fireAt(260_000, chat)
      for (const rewritten of [postOf('new words', { message: later.message }), { ...later, body: 'new words' }]) {
        expect(await sent('writer', chat, heldUntil(900_000, rewritten))).toMatchObject({ refused: 'invalid' })
        expect(await sent('writer', chat, rewritten)).toMatchObject({ refused: 'invalid' })
      }
      expect(await sent('writer', chat, { ...later, mentions: ['everyone'] })).toMatchObject({ seq: 1 })
      expect(await sent('writer', chat, { ...later, id: id() })).toMatchObject(settled)
      expect((await messages(chat)).map((one) => one.body)).toEqual(['old words'])
      expect(await scheduled(chat)).toEqual([])
    })
    test('a post held for later is not held once its author’s post of it came while it was being held', async () => {
      const chat = await newChat()
      const later = postOf('later', { files: [figure(await upload('writer', 7, 7, 7, 7))] })
      expect(
        await overlapping(
          () => sent('writer', chat, heldUntil(900_000, later)),
          () => sent('writer', chat, { ...later, id: id() }),
        ),
      ).toMatchObject([settled, { seq: 1 }])
      expect(await scheduled(chat)).toEqual([])
    })
  })
  describe('live', () => {
    const tell = (chat: string, socket: ChatSocket, frame: unknown) => say(logs.of(chat), socket, frame)
    const socketRows = () => env.db.prepare('select chat_id, who from chat_sockets').all()
    test('a post reaches every other socket, and its sender hears its place', async () => {
      const chat = await newChat()
      const owner = await socketOf('owner', chat)
      const writer = await socketOf('writer', chat)
      owner.take()
      writer.take()
      const post = postOf('live')
      await tell(chat, writer, { t: 'send', event: post })
      expect(writer.take()).toEqual([{ t: 'placed', id: post.id, seq: 1, at: T0 + 200_000 }])
      expect(owner.takeOf('events')[0]?.events).toMatchObject([
        { kind: 'post', id: post.id, body: 'live', seq: 1, author: user('writer') },
      ])
    })
    test('an event counts by what its sender may do at that moment, and goes to who reads the chat at that moment', async () => {
      const chat = await newChat()
      const owner = await socketOf('owner', chat)
      const writer = await socketOf('writer', chat)
      const reader = await socketOf('reader', chat)
      env.db.exec("update space_members set role = 'read' where email = 'writer@example.com'")
      env.db.exec("delete from space_members where email = 'reader@example.com'")
      for (const socket of [owner, writer, reader]) socket.take()
      const post = postOf('to whom')
      await tell(chat, writer, { t: 'send', event: post })
      expect(writer.take()).toEqual([{ t: 'refused', id: post.id, error: 'role' }])
      await tell(chat, owner, { t: 'send', event: post })
      expect(writer.takeOf('events')).toHaveLength(1)
      expect(reader.take()).toEqual([])
    })
    test('a device catches up from the seq it holds, or is told it is too far behind', async () => {
      const chat = await newChat()
      await send('owner', chat, postOf('one'), postOf('two'), postOf('three'))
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
      const chat = await newChat()
      const reader = await socketOf('reader', chat)
      const owner = await socketOf('owner', chat)
      reader.take()
      owner.take()
      const post = postOf('sneaky')
      await tell(chat, reader, { t: 'send', event: post })
      expect(reader.take()).toEqual([{ t: 'refused', id: post.id, error: 'role' }])
      await tell(chat, reader, { t: 'typing' })
      expect(owner.take()).toEqual([])
      await tell(chat, reader, 'not a frame')
      expect(reader.take()).toEqual([{ t: 'refused', id: null, error: 'invalid' }])
    })
    test('typing is relayed at most every three seconds and never stored', async () => {
      const chat = await newChat()
      const owner = await socketOf('owner', chat)
      const writer = await socketOf('writer', chat)
      owner.take()
      await tell(chat, writer, { t: 'typing' })
      await tell(chat, writer, { t: 'typing' })
      expect(owner.take()).toEqual([{ t: 'typing', who: user('writer') }])
      at(203_100)
      await tell(chat, writer, { t: 'typing', parent: 'msg00000001' })
      expect(owner.take()).toEqual([{ t: 'typing', who: user('writer'), parent: 'msg00000001' }])
    })
    test('who is here is said as people come and go, and one that closes is closed back at once (lxorb/orden-issues#1508)', async () => {
      const chat = await newChat()
      const owner = await socketOf('owner', chat)
      const writer = await socketOf('writer', chat)
      expect(owner.takeOf('here').at(-1)?.who.sort()).toEqual([user('owner'), user('writer')].sort())
      const closing = vi.spyOn(writer, 'close')
      await hangUp(logs.of(chat), writer)
      expect(closing.mock.calls).toEqual([[1000]])
      expect(owner.takeOf('here').at(-1)?.who).toEqual([user('owner')])
    })
    test('somebody who appears offline is not here and types nothing, from their next socket or at once', async () => {
      const chat = await newChat()
      const writer = await socketOf('writer', chat)
      const appear = (availability: string) => ask('owner', '/v2/me/profile', { availability }, 'PUT')
      await appear('offline')
      const owner = await socketOf('owner', chat)
      expect(writer.takeOf('here').at(-1)?.who).toEqual([user('writer')])
      await tell(chat, owner, { t: 'typing' })
      expect(writer.takeOf('typing')).toEqual([])
      await appear('dnd')
      expect(writer.takeOf('here').at(-1)?.who.sort()).toEqual([user('owner'), user('writer')].sort())
      await appear('offline')
      expect(writer.takeOf('here').at(-1)?.who).toEqual([user('writer')])
    })
    test('read places follow the reader’s own devices and reach nobody else (lxorb/orden-issues#1899)', async () => {
      const chat = await newChat()
      await send('owner', chat, postOf('one'), postOf('two'))
      const owner = await socketOf('owner', chat)
      const laptop = await socketOf('writer', chat)
      const phone = await socketOf('writer', chat)
      for (const one of [owner, laptop, phone]) one.take()
      await tell(chat, laptop, { t: 'read', seq: 2 })
      await tell(chat, owner, { t: 'read', seq: 1 })
      expect(phone.take()).toEqual([{ t: 'read', who: user('writer'), seq: 2 }])
      expect(owner.take()).toEqual([])
      expect(laptop.take()).toEqual([])
      for (const who of ['reader', 'writer'] as const) {
        expect((await socketOf(who, chat)).takeOf('read'), who).toEqual([])
      }
    })
    test('taking somebody out closes their socket', async () => {
      const chat = await newChat()
      const writer = await socketOf('writer', chat)
      const reader = await socketOf('reader', chat)
      expect(socketRows()).toHaveLength(2)
      await takeOutWriter()
      expect(writer.closedWith?.code).toBe(1008)
      expect(reader.closed).toBe(false)
      expect(socketRows()).toEqual([{ chat_id: chat, who: ids.reader }])
    })
    test('taking somebody out a day after they opened the chat still closes their socket', async () => {
      const chat = await newChat()
      const writer = await socketOf('writer', chat)
      at(25 * 60 * 60 * 1000)
      await socketOf('reader', await newChat())
      await socketOf('reader', chat)
      await takeOutWriter()
      expect(writer.closed).toBe(true)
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
      const writer = await socketOf('writer', await newChat())
      await takeOutWriter()
      expect(writer.closed).toBe(true)
      expect(logs.asked.filter((one) => one.ask === 'revoke')).toHaveLength(251)
    })
    test('ending somebody’s other sessions closes only the ended one, as signed out', async () => {
      const chat = await newChat()
      const ended = await socketOf('writer', chat, undefined, await sha256(people.writer))
      const kept = await signIn(env, 'writer@example.com')
      const staying = await socketOf('writer', chat, undefined, await sha256(kept))
      await call(env, '/v1/sessions', { method: 'DELETE', token: kept })
      expect(ended.closedWith?.code).toBe(4401)
      expect(staying.closed).toBe(false)
    })
    test('a row a day old whose socket is gone is cleared by the next join', async () => {
      const chat = await newChat()
      const other = await newChat()
      logs.of(chat).state.drop(await socketOf('writer', chat))
      at(25 * 60 * 60 * 1000)
      await socketOf('reader', other)
      await logs.of(other).state.idle()
      expect(socketRows()).toEqual([{ chat_id: other, who: ids.reader }])
    })
    test('a device closing while another of the same person joins leaves the row', async () => {
      const chat = await newChat()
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
      expect(socketRows()).toEqual([{ chat_id: chat, who: ids.writer }])
    })
    test('somebody taken out where no revocation reached is closed within a minute', async () => {
      const chat = await newChat()
      const writer = await socketOf('writer', chat, undefined, await sha256(people.writer))
      const owner = await socketOf('owner', chat, undefined, await sha256(people.owner))
      env.db.prepare("delete from space_members where space_id = ? and email = 'writer@example.com'").run(spaceId)
      at(400_000)
      await tell(chat, owner, { t: 'send', event: postOf('still there?') })
      expect(writer.closedWith?.code).toBe(1008)
      expect(owner.closed).toBe(false)
    })
    test('a writer made a reader keeps the socket and posts no more, at once or within a minute where nobody said so', async () => {
      for (const told of [true, false]) {
        at(200_000)
        const chat = await newChat()
        const role = (to: string) =>
          ask('owner', `/v1/spaces/${spaceId}/share/members/writer@example.com`, { role: to }, 'PATCH')
        await role('write')
        const writer = await socketOf('writer', chat, undefined, await sha256(people.writer))
        if (told) await role('read')
        else {
          env.db
            .prepare("update space_members set role = 'read' where space_id = ? and email = 'writer@example.com'")
            .run(spaceId)
          at(400_000)
        }
        writer.take()
        const post = postOf('still?')
        await tell(chat, writer, { t: 'send', event: post })
        expect(writer.closed, String(told)).toBe(false)
        expect(writer.take(), String(told)).toEqual([{ t: 'refused', id: post.id, error: 'role' }])
      }
    })
    test('a guest taken out is closed out by the id the link gave them', async () => {
      const chat = await newChat()
      const visitor = await pointerGuest(chat)
      const reached = await reachAs(env, { id: visitor.id, guest: true }, chat)
      if (!reached) throw new Error('the guest does not reach its chat')
      const socket = await open(
        logs.of(chat),
        { id: visitor.id, guest: true, who: `guest:${visitor.id}`, role: reached.role, device: 'device-guest' },
        { chat, space: reached.space },
      )
      await ask('owner', `/v1/spaces/${spaceId}/share/guests/${visitor.id}?item=${visitor.file}`, undefined, 'DELETE')
      expect(socket.closed).toBe(true)
    })
    test('a guest of the whole space reaches no chat of it (lxorb/orden-issues#1973)', async () => {
      const chat = await newChat()
      const visitor = await pastGuest(env, spaceId)
      expect(await list(visitor)).toEqual([])
      expect(await reachAs(env, { id: visitor.id, guest: true }, chat)).toBeNull()
      expect((await reaching(env, chat)).map((one) => one.id)).not.toContain(visitor.id)
      expect(await reads(visitor, chat)).toBe(404)
      expect((await makeChat(visitor)).status).toBe(404)
      const { json } = await ask<{ members: { who: string }[] }>('owner', `/v2/chats/${chat}/members`)
      expect(json.members.map((one) => one.who)).not.toContain(`guest:${visitor.id}`)
    })
  })
  describe('counted and poked', () => {
    const first = async (who: Key) => (await list(who))[0]
    test('what is said while the listing is being saved is in the listing a second later', async () => {
      const chat = await newChat()
      const named = (body: string) => postOf(body, { mentions: [user('writer')] })
      await send('owner', chat, named('one'))
      const batch = env.DB.batch.bind(env.DB)
      let second: Promise<unknown> | undefined
      vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (all) => {
        second = send('owner', chat, named('two'))
        await vi.waitFor(() => {
          expect(logs.of(chat).state.db.prepare('select seq from events').all()).toHaveLength(2)
        })
        return await batch(all)
      })
      await fireAt(201_000, chat)
      await second
      expect(await first('writer')).toMatchObject({ lastSeq: 1, mentions: 1 })
      await fireAt(203_000, chat)
      expect(await first('writer')).toMatchObject({ lastSeq: 2, mentions: 2 })
      expect(logs.of(chat).state.alarm).toBeNull()
    })
    test('a listing that could not be saved is saved a second later', async () => {
      const chat = await newChat()
      await send('owner', chat, postOf('one'))
      vi.spyOn(env.DB, 'batch').mockRejectedValueOnce(new Error('the database is away'))
      await fireAt(201_000, chat)
      expect(logs.of(chat).state.alarm).toBe(T0 + 202_000)
      await fireAt(202_000, chat)
      expect(await first('writer')).toMatchObject({ lastSeq: 1 })
    })
    test('mentions count until read, and the listing says so within a second', async () => {
      const chat = await newChat()
      const read = (body: object) => ask('writer', `/v2/chats/${chat}/read`, body)
      await send('owner', chat, postOf('look', { mentions: [user('writer')] }))
      await fireAt(201_000, chat)
      expect(await first('writer')).toMatchObject({
        id: chat,
        lastSeq: 1,
        lastAt: T0 + 200_000,
        lastBy: user('owner'),
        readSeq: 0,
        mentions: 1,
      })
      expect(await first('owner')).toMatchObject({ readSeq: 1, mentions: 0 })
      expect((await read({ seq: 1 })).status).toBe(200)
      await read({ seq: 0 })
      await fireAt(203_000, chat)
      expect(await first('writer')).toMatchObject({ readSeq: 1, mentions: 0 })
      await read({ seq: 0, back: true })
      await fireAt(205_000, chat)
      expect(await first('writer')).toMatchObject({ readSeq: 0 })
    })
    test('a reply calls whoever it answers, and @everyone calls everybody', async () => {
      const chat = await newChat()
      const top = postOf('question')
      await send('writer', chat, top)
      await send('owner', chat, postOf('answer', { parent: top.message }))
      await send('linkWriter', chat, postOf('all of you', { mentions: ['everyone'] }))
      await fireAt(201_000, chat)
      expect(await first('writer')).toMatchObject({ mentions: 2 })
      expect(await first('reader')).toMatchObject({ mentions: 1 })
      expect(await first('linkWriter')).toMatchObject({ mentions: 0 })
    })
    test('a message that is deleted calls nobody any more (#2819)', async () => {
      const chat = await newChat()
      const post = postOf('look', { mentions: [user('writer')] })
      await send('owner', chat, post)
      await fireAt(201_000, chat)
      expect(await first('writer')).toMatchObject({ mentions: 1 })
      await send('owner', chat, remove(post.message))
      await fireAt(203_000, chat)
      expect(await first('writer')).toMatchObject({ mentions: 0 })
    })
    test('@everyone and @here call everybody when they are the first thing a cold chat hears (#459)', async () => {
      const chat = await newChat()
      logs.evict(chat)
      await send('owner', chat, postOf('all of you', { mentions: ['everyone'] }))
      await fireAt(201_000, chat)
      expect(await first('writer')).toMatchObject({ mentions: 1 })
      expect(await first('linkReader')).toMatchObject({ mentions: 1 })
      logs.evict(chat)
      at(202_000)
      await send('owner', chat, postOf('who is about', { mentions: ['here'] }))
      await fireAt(203_000, chat)
      expect(await first('reader')).toMatchObject({ mentions: 2 })
    })
    test('everybody, the chat open or not, is poked with their own place once the listing holds it, two seconds apart (#2817)', async () => {
      const chat = await newChat()
      await socketOf('owner', chat)
      const asked = (header: string) =>
        new Map(
          running.asked
            .splice(0)
            .filter((one) => one.ask === 'chat')
            .map((one) => [one.id, one.headers.get(header)]),
        )
      asked('')
      await send('owner', chat, postOf('first', { mentions: [user('writer')] }))
      vi.spyOn(env.DB, 'batch').mockRejectedValueOnce(new Error('the database is away'))
      await fireAt(201_000, chat)
      expect(asked('')).toEqual(new Map())
      await fireAt(202_000, chat)
      expect(asked('x-orden-mentions')).toEqual(
        new Map([
          [ids.owner, '0'],
          [ids.writer, '1'],
          [ids.reader, '0'],
          [ids.linkWriter, '0'],
          [ids.linkReader, '0'],
        ]),
      )
      at(202_500)
      await send('owner', chat, postOf('second'))
      await fireAt(203_000, chat)
      await send('owner', chat, postOf('third'))
      expect(asked('')).toEqual(new Map())
      await fireAt(204_000, chat)
      expect(running.asked.filter((one) => one.ask === 'chat' && one.id === ids.writer)).toHaveLength(1)
      expect(asked('x-orden-seq').get(ids.writer)).toBe('3')
      await ask('writer', `/v2/chats/${chat}/read`, { seq: 2 })
      await fireAt(206_000, chat)
      expect(asked('x-orden-read')).toEqual(new Map([[ids.writer, '2']]))
    })
    test('a poke the hub did not take is owed until it does (#2817)', async () => {
      const chat = await newChat()
      const { hub } = running.of(ids.writer)
      const device = connect(hub, { device: 'device-laptop', who: ids.writer })
      await send('owner', chat, postOf('first'))
      const away = vi.spyOn(hub, 'fetch').mockRejectedValue(new Error('the hub is away'))
      await fireAt(201_000, chat)
      away.mockRestore()
      await fireAt(203_000, chat)
      await fireAt(205_000, chat)
      expect(device.take()).toMatchObject([{ t: 'chat', chat, seq: 1 }])
    })
    test('reading a chat nobody wrote in leaves it asleep (#2817)', async () => {
      const chat = await newChat()
      await ask('writer', `/v2/chats/${chat}/read`, { seq: 0 })
      for (const ms of [202_000, 204_000, 206_000]) await fireAt(ms, chat)
      expect(logs.of(chat).state.alarm).toBeNull()
    })
    test('a hub tells every device of the account, with no words', async () => {
      const chat = await newChat()
      const device = connect(running.of(ids.writer).hub, { device: 'device-laptop', who: ids.writer })
      await send('owner', chat, postOf('secret words'))
      await fireAt(201_000, chat)
      const said = { t: 'chat', chat, seq: 1, at: T0 + 200_000, by: user('owner'), mention: false }
      expect(device.take()).toEqual([{ ...said, readSeq: 0, mentions: 0 }])
    })
  })
  describe('scheduled', () => {
    const failing = (still: () => boolean) =>
      env.justBefore(/update unused_blobs set since = max/, () => {
        if (!still()) return
        failing(still)
        throw new Error('D1 is not answering')
      })
    test('a post held for its time goes as its author then, and can be taken back before', async () => {
      const chat = await newChat()
      const later = postOf('good morning')
      const kept = heldUntil(260_000, later)
      expect(await sent('writer', chat, kept)).toEqual({ id: kept.id, seq: 0, at: T0 + 260_000 })
      expect((await scheduled(chat)).map((one) => one.id)).toEqual([kept.id])
      expect(await events(chat)).toEqual([])
      expect(logs.of(chat).state.alarm).toBe(T0 + 260_000)
      await fireAt(260_000, chat)
      expect(await events(chat)).toMatchObject([{ id: later.id, author: user('writer') }])
      const due = heldUntil(260_000, postOf('written offline, due by now'))
      expect(await send('writer', chat, kept, due, due)).toEqual(
        [kept, due, due].map((one, at) => ({ id: one.id, seq: Math.min(at + 1, 2), at: T0 + 260_000 })),
      )
      const another = postOf('never mind')
      await send('writer', chat, heldUntil(900_000, another))
      expect(await sent('writer', chat, remove(another.message))).toMatchObject(settled)
      expect(await scheduled(chat)).toEqual([])
    })
    test('held again under the same message it is changed, not doubled, and sent now it leaves nothing held', async () => {
      const chat = await newChat()
      const first = postOf('good morning')
      await send('writer', chat, heldUntil(300_000, first))
      const again = heldUntil(500_000, { ...first, id: id(), body: 'good evening' })
      expect(await sent('writer', chat, again)).toEqual({ id: again.id, seq: 0, at: T0 + 500_000 })
      const theirs = heldUntil(400_000, postOf('x', { message: first.message }))
      expect(await sent('owner', chat, theirs)).toMatchObject({ refused: 'invalid' })
      expect(await scheduled(chat)).toMatchObject([
        { id: again.id, sendAt: T0 + 500_000, post: { body: 'good evening' } },
      ])
      expect(logs.of(chat).state.alarm).toBe(T0 + 500_000)
      await fireAt(300_000, chat)
      expect(await events(chat)).toEqual([])
      const later = postOf('see you')
      await send('writer', chat, heldUntil(900_000, later))
      await send('writer', chat, { ...later, id: id(), body: 'see you now' })
      await fireAt(500_000, chat)
      await fireAt(900_000, chat)
      expect(await events(chat)).toMatchObject([
        { message: later.message, body: 'see you now' },
        { message: first.message, body: 'good evening' },
      ])
      expect(await scheduled(chat)).toEqual([])
    })
    test('every device of its author, and nobody else, hears that what waits has changed: held, taken back, refused at its time (lxorb/orden-issues#2808)', async () => {
      const chat = await newChat()
      const writer = await socketOf('writer', chat)
      const owner = await socketOf('owner', chat)
      const heard = () => [writer, owner].map((one) => one.takeOf('scheduled').length)
      const first = postOf('good morning')
      await send('writer', chat, heldUntil(260_000, first))
      expect(heard()).toEqual([1, 0])
      await send('writer', chat, remove(first.message))
      expect(heard()).toEqual([1, 0])
      await send('writer', chat, heldUntil(260_000, postOf('at nine')))
      await send('owner', chat, { kind: 'meta', id: id(), posting: 'owner' })
      expect(heard()).toEqual([1, 0])
      await fireAt(260_000, chat)
      expect(await scheduled(chat)).toMatchObject([{ refused: 'posting' }])
      expect(heard()).toEqual([1, 0])
    })
    test('one whose author lost the space stays, refused', async () => {
      const chat = await newChat()
      await send('writer', chat, heldUntil(260_000, postOf('from the past')))
      await takeOutWriter()
      await fireAt(260_000, chat)
      expect(await events(chat)).toEqual([])
      expect(logs.of(chat).state.db.prepare('select refused from scheduled').get()).toEqual({ refused: 'role' })
    })
    test('one that no longer reads is neither placed nor dropped, and the one beside it is placed (lxorb/orden-issues#2210)', async () => {
      const chat = await newChat()
      const bad = postOf('broken')
      const good = postOf('at nine')
      await send('writer', chat, heldUntil(260_000, bad), heldUntil(260_000, good))
      const db = logs.of(chat).state.db
      db.exec(`update scheduled set post = '{"broken":true}' where message = '${bad.message}'`)
      await fireAt(260_000, chat)
      expect(await events(chat)).toMatchObject([{ id: good.id }])
      expect(db.prepare('select message from scheduled').all()).toEqual([{ message: bad.message }])
    })
    test('one the database could not check a moment is kept for the next alarm', async () => {
      const chat = await newChat()
      const later = postOf('the figure', { files: [figure(await upload('writer', 1, 2, 3, 4))] })
      await send('writer', chat, heldUntil(260_000, later))
      let down = true
      failing(() => down)
      await fireAt(260_000, chat)
      expect(await events(chat)).toEqual([])
      down = false
      await fireAt(290_000, chat)
      expect(await events(chat)).toMatchObject([{ id: later.id }])
    })
    test('one due while its author writes too fast goes once that has passed (lxorb/orden-issues#2753)', async () => {
      const chat = await newChat()
      const later = postOf('at nine')
      await send('writer', chat, heldUntil(230_000, later))
      at(230_000)
      await send('writer', chat, ...Array.from({ length: 10 }, (_, one) => postOf(`burst ${one}`)))
      await fireAt(230_000, chat)
      expect(await events(chat)).toHaveLength(10)
      await fireAt(260_000, chat)
      expect((await events(chat)).at(-1)).toMatchObject({ id: later.id })
      expect(await scheduled(chat)).toEqual([])
    })
    test('one that keeps throwing is tried again later, and the others still go', async () => {
      const chat = await newChat()
      const stuck = postOf('the figure', { files: [figure(await upload('writer', 1, 2, 3, 4))] })
      const fine = postOf('good morning')
      await send('writer', chat, heldUntil(260_000, stuck))
      await send('owner', chat, heldUntil(261_000, fine))
      let down = true
      failing(() => down)
      await fireAt(262_000, chat)
      expect(await events(chat)).toMatchObject([{ id: fine.id }])
      expect(logs.of(chat).state.alarm).toBeGreaterThan(Date.now())
      expect(await fire(logs.of(chat))).toBe(false)
      down = false
      await fireAt(262_000 + 3_600_000, chat)
      expect(await events(chat)).toMatchObject([{ id: fine.id }, { id: stuck.id }])
      expect(logs.of(chat).state.db.prepare('select * from scheduled_tries').all()).toEqual([])
    })
  })
  describe('search', () => {
    const find = async (chat: string, q: string) =>
      (
        await ask<{ hits: { body: string }[] }>('reader', `/v2/chats/${chat}/search?q=${encodeURIComponent(q)}`)
      ).json.hits.map((hit) => hit.body)
    test('words as prefixes and modifiers, in one chat and across them, newest first', async () => {
      await ask('writer', '/v1/me', { name: 'Lucile' }, 'PATCH')
      const thesis = await newChat()
      const other = await newChat()
      const linking = 'reading it tonight https://example.org'
      await send('owner', thesis, postOf('the figures look off on page four'))
      await send('writer', thesis, postOf(linking))
      at(200_500)
      await send('owner', other, postOf('figure it out tonight'))
      expect(await find(thesis, 'fig')).toEqual(['the figures look off on page four'])
      expect(await find(thesis, 'from:@Lucile')).toEqual([linking])
      expect(await find(thesis, 'has:link')).toEqual([linking])
      expect(await find(thesis, 'tonight -reading')).toEqual([])
      const across = async (who: Key) =>
        (await ask<{ hits: { chat: string }[] }>(who, '/v2/chats/search?q=tonight')).json.hits.map((hit) => hit.chat)
      at(201_000)
      for (let made = 0; made < 60; made++) await newChat()
      expect(await across('linkReader')).toEqual([other, thesis])
      expect(await across('stranger')).toEqual([])
    })
    test('finds a pinned message, a mention and who wrote it however many messages came after', async () => {
      await ask('writer', '/v1/me', { name: 'Lucile' }, 'PATCH')
      const chat = await newChat()
      const plan = 'the plan https://example.org'
      const old = postOf(plan, { mentions: [`user:${ids.reader}`] })
      const after = postOf('and on')
      await send('writer', chat, old)
      await send('owner', chat, { kind: 'pin', id: id(), target: old.message, on: true }, after)
      logs
        .of(chat)
        .state.db.prepare(
          `with recursive n(i) as (select 10 union all select i + 1 from n where i < 2100)
           insert into messages (seq, id, author, at, body, json)
             select i, 'after' || i, author, at, body, json from n, messages where messages.id = ?`,
        )
        .run(after.message)
      for (const q of ['has:pin', 'mentions:me', 'from:@Lucile', 'has:link', 'plan after:2000-01-01'])
        expect(await find(chat, q), q).toEqual([plan])
      for (const q of ['plan before:2000-01-01', 'plan in:elsewhere']) expect(await find(chat, q), q).toEqual([])
    })
    test('an edited message is found by its new words and not its old', async () => {
      const chat = await newChat()
      const post = postOf('draft wording')
      await send('owner', chat, post, edit(post.message, 'final text'))
      expect(await find(chat, 'draft')).toEqual([])
      expect(await find(chat, 'final')).toEqual(['final text'])
    })
  })
  describe('files', () => {
    test('are named only once their bytes are there, and fetched by members alone', async () => {
      const chat = await newChat()
      const missing = postOf('look', { files: [figure('f'.repeat(64))] })
      expect(await sent('writer', chat, missing)).toMatchObject({ refused: 'invalid' })
      const hash = await upload('writer', 1, 2, 3, 4)
      const post = postOf('look', { files: [figure(hash)] })
      expect(await sent('writer', chat, post)).toMatchObject({ seq: 1 })
      const read = await ask('linkReader', `/v2/chats/${chat}/files/${hash}`)
      expect(read.status).toBe(200)
      expect(read.text).toBe('\u0001\u0002\u0003\u0004')
      expect(read.headers.get('cache-control')).toContain('immutable')
      expect(await fetched('stranger', chat, hash)).toBe(404)
      await send('writer', chat, remove(post.message))
      expect(await fetched('owner', chat, hash)).toBe(404)
    })
    test('an edit that takes a file off lets it go, unless another message names it', async () => {
      const chat = await newChat()
      const a = await upload('writer', 1, 2, 3, 4)
      const b = await upload('writer', 5, 6, 7, 8)
      const c = await upload('writer', 9, 9, 9, 9)
      const statuses = () => Promise.all([a, b, c].map((hash) => fetched('reader', chat, hash)))
      const post = postOf('look', { files: [figure(a), figure(c)] })
      await send('writer', chat, post, postOf('this one too', { files: [figure(c)] }))
      await send('writer', chat, edit(post.message, 'look again', { files: [figure(b)] }))
      expect(await statuses()).toEqual([404, 200, 200])
      await send('writer', chat, edit(post.message, 'only the words'))
      expect(await statuses()).toEqual([404, 200, 200])
      await send('writer', chat, remove(post.message))
      expect(await statuses()).toEqual([404, 404, 200])
      expect(filesOf(chat)).toEqual([{ hash: c }])
    })
    test('a link preview’s picture is fetched by the members, and goes with its message', async () => {
      const chat = await newChat()
      const picture = await upload('writer', 7, 7, 7, 7)
      const post = postOf('see https://example.com', {
        preview: { url: 'https://example.com', title: 'Example', picture },
      })
      expect(await sent('writer', chat, post)).toMatchObject({ seq: 1 })
      expect(await fetched('reader', chat, picture)).toBe(200)
      expect(await fetched('stranger', chat, picture)).toBe(404)
      expect(filesOf(chat)).toEqual([{ hash: picture }])
      await send('writer', chat, remove(post.message))
      expect(await fetched('reader', chat, picture)).toBe(404)
      expect(filesOf(chat)).toEqual([])
    })
    test('a file named with folders by an older device is kept by its last part, beside a preview titled like a path (lxorb/orden-issues#2210)', async () => {
      const chat = await newChat()
      const hash = await upload('writer', 1, 2, 3, 6)
      const picture = await upload('writer', 7, 7, 7, 6)
      const post = postOf('see https://example.com', {
        files: [{ ...figure(hash), name: '../../a/b.pdf' }],
        preview: { url: 'https://example.com', title: 'x/../evil', picture },
      })
      expect(await sent('writer', chat, post)).toMatchObject({ seq: 1 })
      expect(filesOf(chat)).toHaveLength(2)
      expect((await messages(chat))[0]?.files.map((one) => one.name)).toEqual(['b.pdf'])
      expect(await sent('writer', chat, post)).toMatchObject({ seq: 1 })
    })
    test('a post resent after its file name was kept with folders, before names were cleaned, is the same post (lxorb/orden-issues#2210)', async () => {
      const chat = await newChat()
      const hash = await upload('writer', 1, 2, 3, 7)
      const post = postOf('the picture', { files: [{ ...figure(hash), name: 'a.png' }] })
      expect(await sent('writer', chat, post)).toMatchObject({ seq: 1 })
      logs.of(chat).state.db.exec(`update events set body = replace(body, '"a.png"', '"pictures/a.png"')`)
      expect(await sent('writer', chat, { ...post, id: id() })).not.toHaveProperty('refused')
    })
    test('a page of messages that no longer read still leads to the history before it (lxorb/orden-issues#2210)', async () => {
      const chat = await newChat()
      const posts = ['oldest', 'bad one', 'bad two', 'newest'].map((body) => postOf(body))
      await send('writer', chat, ...posts)
      const breaking = logs.of(chat).state.db.prepare(`update messages set json = '{"broken":true}' where id = ?`)
      for (const one of posts.slice(1, 3)) breaking.run(one.message)
      const bodies: string[] = []
      let next: number | null = Number.MAX_SAFE_INTEGER
      while (next !== null) {
        const page = await state('reader', chat, `?limit=2&before=${String(next)}`)
        bodies.push(...page.messages.map((one) => one.body))
        next = page.next
      }
      expect(bodies).toEqual(['newest', 'oldest'])
    })
    test('a file is let go though another message says its hash in words', async () => {
      const chat = await newChat()
      const hash = await upload('writer', 1, 2, 3, 5)
      const post = postOf('private', { files: [figure(hash)] })
      await send('writer', chat, post)
      await send('owner', chat, postOf(`keep ${hash}`))
      await send('writer', chat, remove(post.message))
      expect(await fetched('owner', chat, hash)).toBe(404)
      expect(filesOf(chat)).toEqual([])
    })
    test('a guest holds no blobs, so attaches none', async () => {
      const chat = await newChat()
      const visitor = await pointerGuest(chat)
      const hash = await upload('owner', 9)
      expect(await sent(visitor, chat, postOf('hello'))).toMatchObject(placed)
      const theirs = postOf('mine now', { files: [figure(hash)] })
      expect(await sent(visitor, chat, theirs)).toMatchObject({ refused: 'invalid' })
    })
    test('open and close with their message also where the database failed at that moment (lxorb/orden-issues#3018)', async () => {
      const chat = await newChat()
      const [hash, later] = [await upload('writer', 3, 0, 1, 8), await upload('writer', 8, 1, 0, 3)]
      const unused = () => env.db.prepare('select hash from unused_blobs').all()
      const sentWhileAway = async (event: unknown) => {
        env.justBefore(/insert into chat_files/, () => {
          throw new Error('the database is away')
        })
        expect(await sent('writer', chat, event)).not.toHaveProperty('refused')
      }
      const post = postOf('look', { files: [figure(hash)] })
      await sentWhileAway(post)
      expect(await fetched('reader', chat, hash)).toBe(404)
      const asked = { 'x-orden-chat-ask': 'held-files', 'x-orden-chat': chat }
      const kept = await logs.of(chat).log.fetch(new Request('https://chats.invalid/', { headers: asked }))
      expect(await kept.json()).toEqual({ hashes: [hash] })
      await fireAt(202_000, chat)
      expect(await fetched('reader', chat, hash)).toBe(200)
      await sentWhileAway(remove(post.message))
      expect(await fetched('reader', chat, hash)).toBe(200)
      await fireAt(204_000, chat)
      expect(await fetched('reader', chat, hash)).toBe(404)
      expect(unused()).toEqual([{ hash }])
      const held = postOf('later', { files: [figure(later)] })
      await send('writer', chat, heldUntil(3_600_000, held))
      await sentWhileAway(remove(held.message))
      expect(unused()).toEqual([{ hash }])
      await fireAt(206_000, chat)
      expect(unused()).toHaveLength(2)
      expect(logs.of(chat).state.db.prepare('select * from owed_files').all()).toEqual([])
    })
    describe('that nothing names any more', () => {
      const unused = () => env.db.prepare('select user_id, hash from unused_blobs order by user_id').all()
      const holders = (hash: string) => {
        const rows = env.db.prepare('select user_id from blobs where hash = ? order by user_id').all(hash)
        return (rows as { user_id: string }[]).map((one) => one.user_id)
      }
      const sweep = () => sweepUnused(env, NIGHTLY, Date.now() + GRACE)
      const picture = (who: Key) => upload(who, 3, 1, 4, 1)
      async function posted(chat: string, hash: string, who: Key = 'writer') {
        const post = postOf('see', { files: [figure(hash)] })
        await send(who, chat, post)
        return post
      }
      async function postedAndDeleted(chat: string, hash: string, who: Key = 'writer') {
        await send(who, chat, remove((await posted(chat, hash, who)).message))
      }
      test('stops counting and being served, once a delete took the last message', async () => {
        const chat = await newChat()
        const hash = await picture('writer')
        const post = await posted(chat, hash)
        expect(unused()).toEqual([])
        await send('writer', chat, remove(post.message))
        expect(unused()).toEqual([{ user_id: ids.writer, hash }])
        expect(await sweep()).toBe(1)
        expect(holders(hash)).toEqual([])
        expect(await stored(env, hash)).toBe(404)
      })
      test.each([
        [
          'the chat is erased',
          async (chat: string) => {
            env.db.prepare('update chats set ended_at = 1 where id = ?').run(chat)
            expect(await sweepChats(env, T0)).toBe(1)
          },
        ],
        [
          'its whole space is purged',
          async () => {
            await ask('owner', `/v1/spaces/${spaceId}`, undefined, 'DELETE')
            await ask('owner', `/v1/trash/spaces/${spaceId}`, undefined, 'DELETE')
          },
        ],
      ])('and once %s, where the one who posted it alone holds it', async (_, end) => {
        const chat = await newChat()
        const hash = await picture('writer')
        await posted(chat, hash)
        await end(chat)
        expect(holders(hash)).toEqual([ids.writer])
        await sweep()
        expect(holders(hash)).toEqual([])
        expect(await stored(env, hash)).toBe(404)
      })
      test.each(['owner', 'stranger'] as const)(
        'leaves the %s, who never posted it, what they hold themselves',
        async (other) => {
          const chat = await newChat()
          const hash = await picture(other)
          await picture('writer')
          await postedAndDeleted(chat, hash)
          expect(unused()).toEqual([{ user_id: ids.writer, hash }])
          await sweep()
          expect(holders(hash)).toEqual([ids[other]])
          expect(await stored(env, hash)).toBe(200)
        },
      )
      test('and an erase waits for what follows a post, and leaves nothing behind', async () => {
        const chat = await newChat()
        const hash = await picture('writer')
        const { log, state } = logs.of(chat)
        let erased: Promise<Response> | undefined
        env.justBefore(/insert into chat_files/, () => {
          erased = log.fetch(new Request('https://chats.invalid/', { headers: { 'x-orden-chat-ask': 'erase' } }))
        })
        await posted(chat, hash)
        expect((await erased)?.status).toBe(204)
        await state.idle()
        expect(state.db.prepare('select name from sqlite_master').all()).toEqual([])
        expect(state.alarm).toBeNull()
      })
      test('and an erased chat keeps nothing, though its alarm and a request were under way', async () => {
        const chat = await newChat()
        await posted(chat, await picture('writer'))
        const held = logs.of(chat)
        const asked = (ask: string) =>
          held.log.fetch(
            new Request('https://chats.invalid/', {
              headers: { 'x-orden-chat-ask': ask, 'x-orden-chat': chat, 'x-orden-who': ids.writer },
            }),
          )
        let erased: Promise<Response> | undefined
        env.justBefore(/^\s*update chats set last_seq/, () => {
          env.db.prepare('delete from chats where id = ?').run(chat)
          env.db.prepare('delete from chat_reads where chat_id = ?').run(chat)
          erased = asked('erase')
        })
        held.state.alarm = 0
        await fire(held)
        expect((await erased)?.status).toBe(204)
        expect((await asked('state')).status).toBe(404)
        env.db.prepare('insert into chats (id, space_id, created_at) values (?, ?, 0)').run(chat, spaceId)
        expect((await asked('state')).status).toBe(200)
        env.db.prepare('delete from chats where id = ?').run(chat)
        let around: Promise<Response>[] = []
        env.justBefore(/from chat_blocks/, () => {
          around = ['erase', 'erase', 'state', 'send'].map(asked)
        })
        expect((await asked('state')).status).toBe(200)
        expect((await Promise.all(around)).map((one) => one.status)).toEqual([204, 204, 404, 404])
        await held.log.alarm()
        expect(env.db.prepare('select who from chat_reads where chat_id = ?').all(chat)).toEqual([])
        expect(held.state.db.prepare('select name from sqlite_master').all()).toEqual([])
        expect(held.state.alarm).toBeNull()
      })
      test('and an erase, which cannot say who posted it, notes nothing where two hold it', async () => {
        const chat = await newChat()
        const hash = await picture('owner')
        await picture('writer')
        await posted(chat, hash)
        env.db.prepare('update chats set ended_at = 1 where id = ?').run(chat)
        expect(await sweepChats(env, T0)).toBe(1)
        expect(unused()).toEqual([])
      })
      test.each(['now', 'in an older version'])('and a member whose own note shows it %s keeps it', async (when) => {
        const chat = await newChat()
        const hash = await picture('owner')
        const made = await ask('owner', `/v1/spaces/${spaceId}/notes`, {
          path: 'Mine.md',
          content: `![](/i/${hash}.png)\n`,
        })
        const note = made.json.note as { id: string; version: number }
        if (when !== 'now') {
          at(3_600_000)
          await ask('owner', `/v1/notes/${note.id}`, { content: 'no picture\n', baseVersion: note.version }, 'PUT')
          expect(env.db.prepare('select 1 from note_versions where note_id = ?').all(note.id)).toHaveLength(2)
        }
        await postedAndDeleted(chat, hash, 'owner')
        await sweep()
        expect(holders(hash)).toEqual([ids.owner])
        expect(await stored(env, hash)).toBe(200)
      })
      test('and more versions than a sweep reads leave it for later, not gone', async () => {
        const chat = await newChat()
        const hash = await picture('owner')
        const note = await noteFile('Long.md', 'words\n')
        const insert = env.db.prepare("insert into note_versions (note_id, at, hash, size, by) values (?, ?, ?, 1, '')")
        for (let one = 0; one < 300; one++) insert.run(note, one + 1, `version-${one}`)
        await postedAndDeleted(chat, hash, 'owner')
        expect(await sweep()).toBe(0)
        expect(holders(hash)).toEqual([ids.owner])
        expect(unused()).toEqual([{ user_id: ids.owner, hash }])
      })
      test('and another chat naming it keeps it, and its author’s right to it', async () => {
        const chat = await newChat()
        const other = await newChat()
        const hash = await picture('writer')
        const there = await posted(other, hash)
        await postedAndDeleted(chat, hash)
        await sweep()
        expect(await fetched('reader', other, hash)).toBe(200)
        expect(holders(hash)).toEqual([ids.writer])
        const again = edit(there.message, 'look again', { files: [figure(hash)] })
        expect(await sent('writer', other, again)).toMatchObject({ seq: 2 })
      })
      test.each(['this chat', 'another chat', 'another chat, refused'])(
        'and a post held for later in %s keeps it',
        async (where) => {
          const chat = await newChat()
          const other = where === 'this chat' ? chat : await newChat()
          const hash = await picture('writer')
          await send('writer', other, heldUntil(3_600_000, postOf('later', { files: [figure(hash)] })))
          if (where.endsWith('refused')) logs.of(other).state.db.exec("update scheduled set refused = 'nope'")
          await postedAndDeleted(chat, hash)
          await sweep()
          expect(holders(hash)).toEqual([ids.writer])
          expect(await stored(env, hash)).toBe(200)
        },
      )
      test.each(['taken back', 'held again without it'])('and is let go of once that post is %s', async (how) => {
        const chat = await newChat()
        const other = await newChat()
        const hash = await picture('writer')
        const later = postOf('later', { files: [figure(hash)] })
        await send('writer', other, heldUntil(3_600_000, later))
        await postedAndDeleted(chat, hash)
        await sweep()
        expect(holders(hash)).toEqual([ids.writer])
        expect(unused()).toEqual([])
        const change = how === 'taken back' ? remove(later.message) : heldUntil(3_600_000, { ...later, files: [] })
        await send('writer', other, change)
        await sweep()
        expect(holders(hash)).toEqual([])
      })
      test.each(['told', 'posted'])('and one %s as its chat is asked stays (lxorb/orden-issues#3018)', async (what) => {
        const chat = await newChat()
        const other = await newChat()
        const hash = await picture('writer')
        await postedAndDeleted(other, hash)
        const postedUntold = async () => {
          env.justBefore(/insert into chat_files/, () => {
            throw new Error('the database is away')
          })
          await posted(chat, hash)
        }
        if (what === 'told') await postedUntold()
        at(201_000)
        const { log } = logs.of(chat)
        const answer = log.fetch.bind(log)
        const asked = vi.spyOn(log, 'fetch').mockImplementationOnce(async (request) => {
          if (what === 'told') expect(await fireAt(202_000, chat)).toBe(true)
          const said = await answer(request)
          if (what === 'posted') await postedUntold()
          return said
        })
        await sweep()
        expect(asked).toHaveBeenCalled()
        expect(holders(hash)).toEqual([ids.writer])
        if (what === 'posted') await fireAt(204_000, chat)
        expect(await fetched('reader', chat, hash)).toBe(200)
      })
      test('and a chat is asked between two posts, not while it takes one (lxorb/orden-issues#3018)', async () => {
        const chat = await newChat()
        const hash = await picture('writer')
        await postedAndDeleted(chat, hash)
        let swept: Promise<number> | undefined
        const batch = env.DB.batch.bind(env.DB)
        vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (all) => {
          const done = await batch(all)
          at(201_000)
          swept = sweep()
          await Promise.race([swept, new Promise((soon) => setTimeout(soon, 100))])
          return done
        })
        await posted(chat, hash)
        await swept
        expect(swept).toBeDefined()
        expect(holders(hash)).toEqual([ids.writer])
        expect(await fetched('reader', chat, hash)).toBe(200)
      })
      test('and a chat that cannot be asked leaves it for later', async () => {
        const chat = await newChat()
        const hash = await picture('writer')
        await postedAndDeleted(chat, hash)
        delete env.CHATS
        expect(await sweep()).toBe(0)
        expect(holders(hash)).toEqual([ids.writer])
        expect(unused()).toEqual([{ user_id: ids.writer, hash }])
      })
    })
  })
  describe('deleted by its id', () => {
    const end = async (who: Key, chat: string) => (await ask(who, `/v2/chats/${chat}`, undefined, 'DELETE')).status
    test('leaves the list, whether its pointer arrived or not, and tells the members', async () => {
      const unlinked = await newChat()
      const named = await newChat()
      await pointer('Thesis', named)
      const devices = (['reader', 'owner'] as const).map((who) =>
        connect(running.of(ids[who]).hub, { device: `device-${who}`, who: ids[who] }),
      )
      expect(await end('writer', unlinked)).toBe(204)
      expect(await end('owner', named)).toBe(204)
      for (const who of ['owner', 'writer', 'reader'] as const) expect(await list(who), who).toEqual([])
      for (const device of devices) expect(device.take()).toMatchObject([{ t: 'chats' }, { t: 'chats' }])
      expect(await reads('owner', named)).toBe(404)
    })
    test('again is still done, and a chat nobody knows is not found', async () => {
      const chat = await newChat()
      expect(await end('owner', chat)).toBe(204)
      expect(await end('owner', chat)).toBe(204)
      expect(await end('owner', 'c_00000000000000000000000000000000')).toBe(404)
      expect(await end('stranger', chat)).toBe(404)
    })
    test('is for those who may write in its space, and not for one handed the pointer alone', async () => {
      const chat = await newChat()
      const secret = await newChat()
      await handStranger(await pointer('Private', secret), 'write')
      expect(await end('reader', chat)).toBe(403)
      expect(await end('linkReader', chat)).toBe(403)
      expect(await end('stranger', secret)).toBe(403)
      expect((await listed('owner')).sort()).toEqual([chat, secret].sort())
      expect(await end('linkWriter', chat)).toBe(204)
    })
    test('or by its pointer alone, comes back as it was once the pointer is put back from Recently deleted', async () => {
      for (const byId of [true, false]) {
        const said = String(byId)
        const chat = await newChat()
        const file = await pointer('Thesis', chat)
        await send('owner', chat, postOf('kept'))
        await deleteFile(file)
        if (byId) await end('owner', chat)
        expect(await list('owner'), said).toEqual([])
        expect((await restoreFile(file)).status, said).toBe(200)
        expect(await listed('owner'), said).toEqual([chat])
        expect(await events(chat), said).toHaveLength(1)
        await deleteFile(file)
      }
    })
    test('ends a chat made a moment ago whose pointer is already in Recently deleted, or already purged', async () => {
      for (const purged of [false, true]) {
        const chat = await newChat()
        const file = await pointer(`Quick ${String(purged)}`, chat)
        await deleteFile(file)
        if (purged) await ask('owner', `/v1/trash/notes/${file}`, undefined, 'DELETE')
        expect(await end('owner', chat), String(purged)).toBe(204)
        expect(rowOf(chat), String(purged)).toMatchObject({ ended_at: T0 + 200_000 })
      }
    })
    test('stays ended when its pointer arrives or goes after it was deleted, and its undo still brings it back', async () => {
      const chat = await newChat()
      await end('owner', chat)
      const file = await pointer('Quick', chat)
      expect(await list('owner')).toEqual([])
      expect(rowOf(chat)).toEqual({ file_id: file, ended_at: T0 + 200_000 })
      await deleteFile(file)
      expect(rowOf(chat)).toMatchObject({ ended_at: T0 + 200_000 })
      expect(await list('owner')).toEqual([])
      await restoreFile(file)
      expect(await listed('owner')).toEqual([chat])
    })
    test('or never given a pointer, ends a week on; a newer one or one with a pointer does not', async () => {
      const orphan = await newChat()
      const named = await newChat()
      await pointer('Thesis', named)
      at(6 * A_DAY)
      const fresh = await newChat()
      await sweepChats(env, T0 + 8 * A_DAY)
      expect(env.db.prepare('select id from chats where ended_at is not null').all()).toEqual([{ id: orphan }])
      expect((await listed('owner')).sort()).toEqual([named, fresh].sort())
    })
    test('is not ended while a pointer to it stands in its space, a duplicate or the one it was moved away from and back to', async () => {
      const [copied, carried] = [await newChat(), await newChat()]
      const first = await pointer('Thesis', copied)
      const copy = await noteFile('Thesis copy.chat', chatText({ v: 1, chat: copied, icon: 'rocket' }))
      const stayed = await pointer('Talk', carried)
      for (const space of [await newSpace('owner'), spaceId]) await patch('owner', carried, { space })
      await deleteFile(first)
      await ask('owner', `/v1/trash/notes/${first}`, undefined, 'DELETE')
      const get = env.NOTES.get.bind(env.NOTES)
      env.NOTES.get = () => Promise.reject(new Error('the bucket is not answering'))
      await sweepChats(env, T0 + 8 * A_DAY)
      for (const chat of [copied, carried]) expect(rowOf(chat)).toMatchObject({ ended_at: null })
      env.NOTES.get = get
      await sweepChats(env, T0 + 8 * A_DAY)
      expect(rowOf(copied)).toEqual({ file_id: copy, ended_at: null })
      expect(rowOf(carried)).toEqual({ file_id: stayed, ended_at: null })
      expect((await listed('owner')).sort()).toEqual([copied, carried].sort())
      await deleteFile(copy)
      await ask('owner', `/v1/trash/notes/${copy}`, undefined, 'DELETE')
      env.NOTES.get = async (key: string) => {
        env.NOTES.get = get
        await pointer('Written while the space is read', copied)
        return get(key)
      }
      await sweepChats(env, T0 + 8 * A_DAY)
      expect(rowOf(copied)).toMatchObject({ ended_at: null })
    })
    test('comes back with its own file, though another file of it arrived after it was deleted', async () => {
      const chat = await newChat()
      const file = await pointer('Thesis', chat)
      await deleteFile(file)
      await ask('owner', `/v2/chats/${chat}`, undefined, 'DELETE')
      await noteFile('Late.chat', chatText({ v: 1, chat, icon: 'rocket' }))
      expect(await list('owner')).toEqual([])
      await restoreFile(file)
      expect(await listed('owner')).toEqual([chat])
    })
    test('is listed by a file of it that stands, from the moment another one goes, comes or comes back', async () => {
      const chat = await newChat()
      const first = await pointer('Thesis', chat)
      const copy = await pointer('Projects/Thesis', chat)
      const shown = async () => (await list('writer')).map((one) => [one.id, one.file])
      await deleteFile(first)
      expect(await shown()).toEqual([[chat, copy]])
      await deleteFile(copy)
      expect(await shown()).toEqual([])
      await ask('owner', `/v2/chats/${chat}`, undefined, 'DELETE')
      await restoreFile(first)
      expect(await shown()).toEqual([[chat, first]])
      await deleteFile(first)
      const anew = await noteFile('Made again.chat', chatText({ v: 1, chat, icon: 'rocket' }))
      expect(await shown()).toEqual([[chat, anew]])
      const other = await newChat()
      const others = await pointer('Another', other)
      await deleteFile(anew)
      expect(await shown()).toEqual([[other, others]])
    })
  })
  describe('its pointer, on sync v1', () => {
    test('a v1 account makes a chat, writes its pointer, posts and lists it', async () => {
      const chat = await newChat()
      const file = await pointer('Thesis', chat)
      expect(rowOf(chat)).toMatchObject({ file_id: file })
      const feed = await ask('writer', `/v1/spaces/${spaceId}/changes`)
      expect(feed.json.notes.map((one) => one.path)).toContain('Thesis.chat')
      expect(await sent('writer', chat, postOf('from v1'))).toMatchObject({ seq: 1 })
      expect(await listed('writer')).toEqual([chat])
    })
    test('a pointer copied into another space reaches nothing for its people', async () => {
      const chat = await newChat()
      const file = await pointer('Thesis', chat)
      const copy = await ask('stranger', `/v1/spaces/${await newSpace('stranger')}/notes`, {
        path: 'Copied.chat',
        content: chatText({ v: 1, chat }),
      })
      expect(copy.status).toBe(201)
      expect(await reads('stranger', chat)).toBe(404)
      expect(await list('stranger')).toEqual([])
      expect(rowOf(chat)).toMatchObject({ file_id: file })
    })
    test('a private chat is its pointer shared on its own', async () => {
      const team = await newChat()
      const secret = await newChat()
      await handStranger(await pointer('Private', secret), 'write')
      expect((await list('stranger')).map((one) => [one.id, one.role])).toEqual([[secret, 'write']])
      expect(await sent('stranger', secret, postOf('hi'))).toMatchObject({ seq: 1 })
      expect((await ask('stranger', `/v2/chats/${team}/events`, { events: [postOf('hi')] })).status).toBe(404)
    })
    test('a pointer in Recently deleted is still the chat; purged, the chat ends a month on', async () => {
      const chat = await newChat()
      const file = await pointer('Thesis', chat)
      await send('owner', chat, postOf('kept'))
      await deleteFile(file)
      expect(await events(chat)).toHaveLength(1)
      for (const who of ['owner', 'writer'] as const) expect(await list(who), who).toEqual([])
      env.db.prepare('delete from notes where id = ?').run(file)
      const purged = T0 + 300_000
      await sweepChats(env, purged)
      expect(await list('owner')).toEqual([])
      expect(await sweepChats(env, purged + 29 * A_DAY)).toBe(0)
      expect(await sweepChats(env, purged + 31 * A_DAY)).toBe(1)
      await sweepLeftovers(env, purged + 31 * A_DAY)
      expect(env.db.prepare('select id from chats').all()).toEqual([])
      expect(env.db.prepare('select what from leftovers').all()).toEqual([])
      expect(logs.of(chat).state.db.prepare("select name from sqlite_master where type = 'table'").all()).toEqual([])
    })
    test('a pointer is never a room', async () => {
      const file = await pointer('Thesis', await newChat())
      const knock = await call(env, `/rooms/${file}`, {
        headers: { upgrade: 'websocket', 'sec-websocket-protocol': `${subprotocol(people.owner)}, orden.closes` },
      })
      expect(knock.shut?.code).toBe(4404)
    })
  })
  describe('Move to space', () => {
    test('takes the history along and changes who reaches it', async () => {
      const chat = await newChat()
      await send('writer', chat, postOf('before the move'))
      const writer = await socketOf('writer', chat)
      const elsewhere = await newSpace('owner')
      expect((await patch('writer', chat, { space: elsewhere })).status).toBe(404)
      expect((await patch('owner', chat, { space: elsewhere })).status).toBe(200)
      expect(writer.closed).toBe(true)
      expect(await reads('writer', chat)).toBe(404)
      expect(await events(chat)).toHaveLength(1)
      expect((await list('owner')).map((one) => one.space)).toEqual([elsewhere])
    })
    test('somebody handed only the pointer cannot take the chat into their own space', async () => {
      const chat = await newChat()
      await handStranger(await pointer('Private', chat), 'write')
      expect((await patch('stranger', chat, { space: await newSpace('stranger') })).status).toBe(403)
      expect((await list('owner')).map((one) => one.space)).toEqual([spaceId])
    })
    test('a writer moves it between the owner’s spaces, never out of them', async () => {
      const chat = await newChat()
      expect((await patch('writer', chat, { space: await newSpace('writer') })).status).toBe(403)
      expect((await list('owner')).map((one) => one.space)).toEqual([spaceId])
      const next = await newSpace('owner')
      await ask('owner', `/v1/spaces/${next}/share/invite`, { email: 'writer@example.com', role: 'write' })
      expect((await patch('writer', chat, { space: next })).status).toBe(200)
      expect((await list('owner')).map((one) => one.space)).toEqual([next])
    })
  })
  describe('categories', () => {
    interface Category {
      id: string
      space: string
      name: string
      place: number
    }
    const category = (who: Key, name: string, space = spaceId) =>
      ask<{ category: Category }>(who, '/v2/chats/categories', { space, name })
    const projects = async () => (await category('owner', 'Projects')).json.category.id
    const change = async (who: Key, id: string, body: object | undefined, method: string) =>
      (await ask(who, `/v2/chats/categories/${id}`, body, method)).status
    const listing = async (who: Key) =>
      (
        await ask<{ chats: { id: string; category?: string | null; place?: number | null }[]; categories: Category[] }>(
          who,
          '/v2/chats',
        )
      ).json
    test('writers of the whole space make, rename and order them; readers and strangers cannot', async () => {
      const first = await category('writer', '  Projects  ')
      expect(first.status).toBe(201)
      expect(first.json.category).toMatchObject({ space: spaceId, name: 'Projects', place: 1 })
      for (const [who, name, status] of [
        ['linkWriter', 'Guests', 201],
        ['reader', 'No', 403],
        ['linkReader', 'No', 403],
        ['stranger', 'No', 404],
        ['owner', '   ', 400],
      ] as const) {
        expect((await category(who, name)).status, who).toBe(status)
      }
      const id = first.json.category.id
      expect(await change('owner', id, { name: 'Work', place: 5 }, 'PATCH')).toBe(200)
      expect(await change('reader', id, { name: 'Mine' }, 'PATCH')).toBe(403)
      for (const who of ['reader', 'linkReader'] as const) {
        expect((await listing(who)).categories.map((one) => [one.name, one.place])).toEqual([
          ['Guests', 2],
          ['Work', 5],
        ])
      }
      expect((await listing('stranger')).categories).toEqual([])
    })
    test('a chat is filed into one of its own space, and a deleted category lets its chats out', async () => {
      const chat = await newChat()
      const id = await projects()
      const foreign = (await category('owner', 'There', await newSpace('owner'))).json.category.id
      expect((await patch('reader', chat, { category: id, place: null })).status).toBe(403)
      expect((await patch('owner', chat, { category: foreign, place: null })).status).toBe(404)
      expect((await patch('writer', chat, { category: id, place: 2 })).status).toBe(200)
      expect((await listing('reader')).chats).toMatchObject([{ category: id, place: 2 }])
      expect(await change('reader', id, undefined, 'DELETE')).toBe(403)
      expect(await change('writer', id, undefined, 'DELETE')).toBe(204)
      const after = await listing('owner')
      expect(after.chats).toMatchObject([{ id: chat, category: null, place: null }])
      expect(after.categories.map((one) => one.name)).toEqual(['There'])
    })
    test('changes that meet keep both, and no chat is filed into a category that is gone', async () => {
      const chat = await newChat()
      const id = await projects()
      env.justBefore(/^\s*update chat_categories/, () => env.db.exec("update chat_categories set name = 'Work'"))
      expect(await change('owner', id, { place: 7 }, 'PATCH')).toBe(200)
      expect((await listing('owner')).categories).toMatchObject([{ name: 'Work', place: 7 }])
      env.justBefore(/^\s*update chats set category_id/, () => env.db.exec('delete from chat_categories'))
      expect((await patch('owner', chat, { category: id })).status).toBe(404)
      expect((await listing('owner')).chats).toMatchObject([{ id: chat, category: null }])
    })
    test('a chat made for a category of its own space stands in it from the start (lxorb/orden-issues#2606)', async () => {
      const foreign = (await category('owner', 'There', await newSpace('owner'))).json.category.id
      const id = await projects()
      for (const asked of [id, foreign]) await ask('writer', '/v2/chats', { space: spaceId, category: asked })
      expect(new Set((await listing('owner')).chats.map((one) => one.category))).toEqual(new Set([id, null]))
    })
    test('every change pokes everybody in the space through their hub', async () => {
      const told = () =>
        running.asked
          .splice(0)
          .filter((one) => one.ask === 'chats')
          .map((one) => [one.id, one.headers.get('x-orden-space')])
          .sort()
      const everybody = MEMBERS.map((who) => [ids[who], spaceId]).sort()
      told()
      const id = await projects()
      expect(told()).toEqual(everybody)
      await change('owner', id, undefined, 'DELETE')
      expect(told()).toEqual(everybody)
    })
    test('moving a chat to another space takes it out of its category', async () => {
      const chat = await newChat()
      await patch('owner', chat, { category: await projects() })
      await patch('owner', chat, { space: await newSpace('owner') })
      expect((await listing('owner')).chats).toMatchObject([{ id: chat, category: null }])
    })
  })
  test('what pings is the person’s per chat, and every device reads it back', async () => {
    const chat = await newChat()
    const set = (body: object) => ask('reader', `/v2/chats/${chat}/me`, body, 'PUT')
    const wanted = { notify: 'mentions', mutedUntil: T0 + 3_600_000 }
    expect((await set(wanted)).json).toEqual(wanted)
    await set({ mutedUntil: null })
    expect((await list('reader'))[0]).toMatchObject({ notify: 'mentions', mutedUntil: null })
    expect((await set({ notify: 'sometimes' })).status).toBe(400)
  })
  test('the door lets in whoever reaches the chat, and says at what role', async () => {
    const chat = await newChat()
    const door = doorway()
    env.CHATS = door.ROOMS
    const knock = (token: string, closes = ', orden.closes') =>
      call(env, `/v2/chats/${chat}/socket`, {
        headers: {
          upgrade: 'websocket',
          'sec-websocket-protocol': `${subprotocol(token)}, orden.device.device-one${closes}`,
        },
      })
    for (const [who, role] of ROLES) {
      expect((await knock(people[who])).status, who).toBe(200)
      const told = Object.fromEntries(door.asked.at(-1) ?? [])
      expect(told, who).toMatchObject({
        'x-orden-role': role,
        'x-orden-chat-ask': 'join',
        'x-orden-space': spaceId,
        'x-orden-device': 'device-one',
        'x-orden-login': await sha256(people[who]),
      })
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
