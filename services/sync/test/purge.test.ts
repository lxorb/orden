import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { type PullResponse, type PushResponse, seedUpdate } from '@orden/sync-core'
import { receive, syncStep1, syncUpdate, TEXT } from '@orden/rooms'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { sweepChats } from '../src/sync-server-chats/src/chats/sweep'
import { sweepLeftovers } from '../src/sync-server-engine/src/leftovers'
import { saveNote } from '../src/sync-server-engine/src/notes'
import { purgeExpired } from '../src/sync-server-engine/src/trash'
import { DEVICES_COUNT_FOR, GRACE, NIGHTLY, sweepUnused } from '../src/sync-server-engine/src/unused'
import { FRONT_REV } from '../src/sync-server/src/site/front'
import type { Note } from '../src/sync-server/src/types'
import { sweepVersions } from '../src/sync-server/src/versions'
import { call, joined, type Reply, signIn, stored, type TestEnv, testEnv, pastGuest } from './harness'
import { FakeSocket } from './room'
import { framed, type Live, live } from './sync2'

const DAY = 24 * 60 * 60 * 1000
const DOWN = 'D1 is not answering'
const TOMBSTONE = { deleted: 1, deleted_at: null, hash: '', size: 0 }
interface Answers {
  results: Record<string, unknown>[]
}
interface Row {
  deleted: number
  deleted_at: number | null
  hash: string
  size: number
}
let env: TestEnv
let rooms: Live
let token: string
let space: string
const ask = <T = Reply>(method: string, path: string, body?: object, as = token) =>
  call<T>(env, path, { method, token: as, ...(body && { body }) })
const makeSpace = async (name: string, as = token): Promise<string> =>
  (await ask('POST', '/v1/spaces', { name }, as)).json.space.id
const make = async (path: string, content: string): Promise<string> =>
  (await ask('POST', `/v1/spaces/${space}/notes`, { path, content })).json.note.id
const ops = (list: object[], as = token, into = space) =>
  ask<Answers>('POST', `/v2/spaces/${into}/ops`, { ops: list }, as)
const drop = (id: string) => ask('DELETE', `/v1/notes/${id}`)
const purge = async (id: string) => (await ask('DELETE', `/v1/trash/notes/${id}`)).status
const prepare = (into = space, as = token) => ask('POST', `/v2/spaces/${into}/prepare`, undefined, as)
const row = (id: string) =>
  env.db.prepare('select deleted, deleted_at, hash, size from notes where id = ?').get(id) as Row
const count = (from: string, ...args: string[]) =>
  (env.db.prepare(`select count(*) as n from ${from}`).get(...args) as { n: number }).n
const leftover = (what: string) => count('leftovers where what = ?', what)
const kept = (id: string) => rooms.of(id).state.kept.size
const shaOf = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const shown = (...hashes: string[]) => hashes.map((hash) => `![](https://orden.so/i/${hash}.png)`).join('\n')
const insert = (table: string, values: Record<string, string | number | null>) =>
  env.db
    .prepare(
      `insert into ${table} (${Object.keys(values).join(', ')})
       values (${Object.keys(values)
         .map(() => '?')
         .join(', ')})`,
    )
    .run(...Object.values(values))
async function upload(text: string, type = 'image/png'): Promise<string> {
  const raw = new TextEncoder().encode(text)
  const up = await call(env, `/v1/blobs/${shaOf(raw)}`, {
    method: 'PUT',
    token,
    raw,
    headers: { 'content-type': type },
  })
  expect(up.status).toBeLessThan(300)
  return shaOf(raw)
}
beforeEach(async () => {
  env = testEnv()
  rooms = live(env)
  token = await signIn(env, 'owner@example.com')
  space = await makeSpace('Secrets')
})
afterEach(() => env.close())
async function pushed(id: string, as: string, seq: number, base: Uint8Array, update: Uint8Array) {
  const docs = [{ id, push: `${as.slice(0, 6)}-${id}`, epoch: 1, seq, base, update, at: 1 }]
  return (await framed<PushResponse>(env, '/v2/docs/push', as, { docs })).value
}
async function heldInARoom(path: string, text: string, typed = 'x'): Promise<string> {
  const id = await make(path, text)
  await prepare()
  const doc = new Y.Doc()
  Y.applyUpdateV2(doc, seedUpdate(id, 1, text))
  const base = Y.encodeStateVector(doc)
  doc.getText(TEXT).insert(0, typed)
  expect((await pushed(id, token, 1, base, Y.encodeStateAsUpdateV2(doc, base))).docs[0]).toMatchObject({ ok: true })
  await rooms.settle()
  return id
}
async function purgedNote(): Promise<string> {
  const id = await heldInARoom('Secret.md', 'one\nPURGE ME\n')
  await drop(id)
  expect(await purge(id)).toBe(200)
  return id
}
async function anotherAccount(): Promise<{ token: string; space: string }> {
  const other = await signIn(env, 'other@example.com')
  const theirs = await makeSpace('Mine', other)
  await prepare(theirs, other)
  return { token: other, space: theirs }
}
const createUnder = async (as: { token: string; space: string }, id: string, op = `make-${id}`) =>
  (await ops([{ op, t: 'create', id, kind: 'note', parent: null, name: 'Mine.md', seen: 0 }], as.token, as.space)).json
    .results[0]
const KEPT = {
  search: 'note_search where note_id',
  pictures: 'note_pictures where note_id',
  versions: 'note_versions where note_id',
  answers: 'form_answers where note_id',
  paths: 'blog_paths where note_id',
  published: 'published_notes where note_id',
  activity: 'note_activity where note_id',
  members: 'space_members where item',
  links: 'space_links where item',
  requests: 'space_requests where item',
  invited: 'guest_members where item',
  guests: 'guests where substr(id, 7)',
  chats: 'chats where ended_at is null and file_id',
  once: 'once_shared where item',
  terms: 'term_sessions where ended_at is null and term',
}
const remaining = (id: string): Record<string, number> =>
  Object.fromEntries(Object.entries(KEPT).map(([what, from]) => [what, count(`${from} = ?`, id)]))
const NOTHING = Object.fromEntries(Object.keys(KEPT).map((what) => [what, 0]))
const HASH = 'c'.repeat(64)
const bodyOf = (id: string) => `spaces/${space}/${id}`
const versionOf = (id: string) => `versions/${shaOf(id)}`
async function held(path = 'Held.md'): Promise<string> {
  const id = await heldInARoom(path, 'one\nKEEP ME\n')
  const guest = `guest-${id}`
  const here = { space_id: space, created_at: 1 }
  const own = { note_id: id, space_id: space }
  insert('note_search', { ...own, path, title: 'T', body: 'WORDS' })
  insert('note_pictures', { note_id: id, hash: HASH })
  insert('note_versions', { note_id: id, at: 1, hash: shaOf(id), size: 1, by: '', held: 0 })
  await env.NOTES.put(versionOf(id), 'OLD WORDS')
  insert('form_answers', { ...own, id: `form-${id}`, at: 1, answers: '{}', bytes: 2 })
  insert('blog_paths', { ...own, slug: `old-${id}`, at: 1 })
  insert('published_notes', { ...own, slug: `held-${id}`, published_at: 1, updated_at: 1 })
  insert('note_activity', { ...own, id: `line-${id}`, kind: 'shared', at: 1, detail: '{"to":"m@example.com"}' })
  insert('space_members', { ...here, email: 'm@example.com', item: id, role: 'read' })
  insert('space_links', { ...here, item: id, token: `token-${id}`, role: 'read', mode: 'open' })
  insert('space_requests', { ...here, email: 'q@example.com', item: id, role: 'read' })
  insert('once_shared', { space_id: space, item: id, at: 1 })
  insert('guests', { id: guest, name: 'Owl', created_at: 1 })
  insert('guest_members', { ...here, guest_id: guest, item: id, role: 'read', joined_at: 1 })
  insert('chats', { ...here, id: `chat-${id}`, file_id: id, last_seq: 0, topic: '', posting: 'writers', slowmode: 0 })
  insert('term_sessions', { term: id, machine: 'machine', session: `session-${id}`, user_id: 'u', created_at: 1 })
  await drop(id)
  return id
}
function bucketFails(): () => void {
  const bucket = env.NOTES as unknown as { delete(keys: string | string[]): Promise<void> }
  const real = bucket.delete.bind(bucket)
  bucket.delete = () => Promise.reject(new Error('the bucket is not answering'))
  return () => {
    bucket.delete = real
  }
}
function failing(sql: RegExp, only = ''): () => void {
  const real = env.DB.prepare.bind(env.DB)
  let down = true
  env.DB.prepare = (text: string) => {
    const statement = real(text)
    if (!sql.test(text)) return statement
    const bind = statement.bind.bind(statement)
    const run = statement.run.bind(statement)
    let named = !only
    statement.bind = (...args: unknown[]) => {
      named ||= args.some((one) => typeof one === 'string' && one.includes(only))
      return bind(...args)
    }
    statement.run = (...args: []) => {
      if (down && named) throw new Error(DOWN)
      return run(...args)
    }
    return statement
  }
  return () => {
    down = false
  }
}
describe('a space purged from Recently deleted', () => {
  async function purged(): Promise<string> {
    const id = await heldInARoom('Secret.md', 'one\nTOP SECRET\n')
    expect(kept(id)).toBeGreaterThan(0)
    await ask('DELETE', `/v1/spaces/${space}`)
    expect((await ask('DELETE', `/v1/trash/spaces/${space}`)).status).toBe(200)
    return id
  }
  test('lets nobody else make a note under one of its ids', async () => {
    const id = await purged()
    const other = await anotherAccount()
    expect(await createUnder(other, id)).toMatchObject({ refused: 'gone' })
    const doc = new Y.Doc()
    doc.getText(TEXT).insert(0, 'y')
    const value = await pushed(id, other.token, 0, new Uint8Array([0]), Y.encodeStateAsUpdateV2(doc))
    expect(value.docs[0]).toMatchObject({ refused: 'gone' })
    expect(JSON.stringify(value)).not.toContain('SECRET')
  })
  test('writes down its versions, empties its rooms, and frees an id only once its room is empty', async () => {
    const id = await purged()
    expect(count("leftovers where what like 'versions/%'")).toBeGreaterThan(0)
    expect(count('note_versions where note_id = ?', id)).toBe(0)
    expect(env.db.prepare('select id from retired_notes').all()).toEqual([{ id }])
    await sweepLeftovers(env)
    expect(kept(id)).toBe(0)
    expect(count('retired_notes')).toBe(0)
  })
  test('frees its ids the next night when the server stops while it writes down what it emptied', async () => {
    await purged()
    env.justBefore(/delete from retired_notes/, () => {
      throw new Error('the server stopped')
    })
    await expect(sweepLeftovers(env)).rejects.toThrow('the server stopped')
    await sweepLeftovers(env)
    expect(count('retired_notes')).toBe(0)
    expect(count('leftovers')).toBe(0)
  })
  test('takes away its chats, who it was shared with, and a guest that was in nothing else', async () => {
    insert('chats', { id: 'c_space', space_id: space, created_at: 1 })
    await ask('PUT', `/v1/spaces/${space}/share/link`, { role: 'read', mode: 'open' })
    const guest = await pastGuest(env, space, 'read')
    const me = async () => (await ask('GET', '/v1/me', undefined, guest.token)).status
    expect(await me()).toBe(200)
    await purged()
    for (const table of ['space_members', 'space_links', 'space_requests', 'guest_members']) {
      expect(count(`${table} where space_id = ?`, space), table).toBe(0)
    }
    expect(await me()).toBe(401)
    expect(count("chats where id = 'c_space' and ended_at is null")).toBe(0)
  })
})
describe('a note purged from Recently deleted', () => {
  test('is not pulled from its room, which is emptied at once, and the sweep still names it', async () => {
    const id = await purgedNote()
    const { value } = await framed<PullResponse>(env, '/v2/docs/pull', token, {
      docs: [{ id, epoch: 1, sv: new Uint8Array([0]) }],
    })
    expect(value.docs[0]).toMatchObject({ refused: 'gone' })
    expect(JSON.stringify(value)).not.toContain('PURGE')
    expect([kept(id), leftover(`rooms/${id}`)]).toEqual([0, 1])
    await sweepLeftovers(env)
    expect(kept(id)).toBe(0)
  })
  test('keeps its id, so nobody makes a note under it - not even its own space - and nobody restores it', async () => {
    const id = await purgedNote()
    await sweepLeftovers(env)
    expect(await createUnder({ token, space }, id)).toMatchObject({ refused: 'gone' })
    expect(await createUnder(await anotherAccount(), id)).toMatchObject({ refused: 'gone' })
    const back = await ops([{ op: 'back', t: 'restore', id, seen: 1_000_000 }])
    expect(back.json.results[0]).toMatchObject({ refused: 'gone' })
    expect(row(id)).toEqual(TOMBSTONE)
  })
  test('ends the chat its file opened, then and at the nightly sweep', async () => {
    const id = await heldInARoom('Talk.md', 'one\n')
    insert('chats', { id: 'c_file', space_id: space, file_id: id, created_at: 1 })
    await drop(id)
    await purge(id)
    const open = () => count("chats where id = 'c_file' and ended_at is null")
    expect(open()).toBe(0)
    env.db.exec("update chats set ended_at = null where id = 'c_file'")
    await sweepChats(env, Date.now())
    expect(open()).toBe(0)
  })
  test.each(['v1', 'v2'])('answers a later write as a note that is not there, on sync %s', async (sync) => {
    const id = await make('Gone.md', 'secret words')
    if (sync === 'v2') await prepare()
    await drop(id)
    await purge(id)
    const { version } = env.db.prepare('select version from notes where id = ?').get(id) as { version: number }
    const put = await ask('PUT', `/v1/notes/${id}`, { content: 'edited offline', baseVersion: version })
    expect(put.status).toBe(404)
    expect(row(id)).toEqual(TOMBSTONE)
    expect((await ask('GET', `/v1/notes/${id}`)).status).toBe(404)
  })
})
test('a room erased while its object lives hands the next socket none of its words, and opens again', async () => {
  const id = await heldInARoom('Gone.md', 'TOP SECRET\n', 'more ')
  const { room, state } = rooms.of(id)
  const enter = async () => {
    const socket = new FakeSocket()
    const wire = socket as unknown as WebSocket
    const doc = new Y.Doc()
    const awareness = new Awareness(doc)
    const say = async (message: Uint8Array) => {
      await room.webSocketMessage(wire, message.slice().buffer)
      await state.idle()
      for (const one of socket.take()) {
        const answer = receive(one, doc, awareness, 'room')
        if (answer) await say(answer)
      }
    }
    await room.enter(wire, { noteId: id, spaceId: space, kind: 'words' })
    await say(syncStep1(doc))
    const text = doc.getText(TEXT)
    const type = async (words: string) => {
      const before = Y.encodeStateVector(doc)
      text.insert(text.length, words)
      await say(syncUpdate(Y.encodeStateAsUpdate(doc, before)))
    }
    return { socket, words: () => text.toJSON(), type }
  }
  const first = await enter()
  expect(first.words()).toContain('TOP SECRET')
  const erased = await room.fetch(new Request('https://room/', { headers: { 'x-orden-erase': 'yes' } }))
  expect(erased.status).toBe(204)
  expect(first.socket.closed).toBe(true)
  await env.NOTES.delete(bodyOf(id))
  env.db.prepare("update notes set epoch = 0, epoch_base = '', hash = '', size = 0 where id = ?").run(id)
  const next = await enter()
  expect(next.socket.closed).toBe(false)
  expect(next.words()).toBe('')
  await next.type('fresh\n')
  await rooms.settle()
  expect(await (await env.NOTES.get(bodyOf(id)))?.text()).toBe('fresh\n')
})
describe('a note restored and purged at once', () => {
  function beforeNextBatch(work: () => Promise<unknown>) {
    const real = env.DB.batch.bind(env.DB)
    env.DB.batch = async (statements: D1PreparedStatement[]) => {
      env.DB.batch = real
      await work()
      return await real(statements)
    }
  }
  test('stays, whole and with its history, when the restore is first', async () => {
    const id = await held()
    const [before, whole] = [row(id), remaining(id)]
    env.justBefore(/select kind, hash, paper, front_rev, size/, () => {
      env.db.prepare('update notes set deleted = 0, deleted_at = null where id = ?').run(id)
    })
    expect(await purge(id)).toBe(404)
    for (const later of [() => Promise.resolve(), () => sweepLeftovers(env)]) {
      await later()
      expect(row(id)).toMatchObject({ deleted: 0, hash: before.hash, size: before.size })
      expect(remaining(id)).toEqual(whole)
      expect(env.keys()).toEqual(expect.arrayContaining([bodyOf(id), versionOf(id)]))
      expect((await ask('GET', `/v1/notes/${id}`)).json.content).toContain('KEEP ME')
    }
  })
  const restore = async (id: string) => (await ask('POST', `/v1/trash/notes/${id}/restore`)).status
  test.each([
    [
      'a tree batch',
      () => heldInARoom('Both.md', 'KEEP ME'),
      async (id: string) =>
        (await ops([{ op: 'back', t: 'restore', id, seen: 1_000_000 }])).json.results[0]?.refused === 'gone' ? 404 : 0,
    ],
    ['Recently deleted’s restore', () => heldInARoom('Both.md', 'KEEP ME'), restore],
    ['a restore on a v1 tree, a row written by path', () => make('Old.md', 'KEEP ME'), restore],
  ])('stays gone when the purge is first, under %s', async (_, made, back) => {
    const id = await made()
    await drop(id)
    beforeNextBatch(() => purge(id))
    expect(await back(id)).toBe(404)
    expect(row(id)).toEqual(TOMBSTONE)
  })
})
describe('a purge the database fails part way', () => {
  test.each([
    ['who once held it', /delete from once_shared/],
    ['its pictures', /delete from note_pictures/],
    ['its versions', /delete from note_versions/],
    ['the blobs it stops using', /insert into unused_blobs/],
    ['what is left in the bucket and the room', /insert or ignore into leftovers/],
    ['its chat', /update chats set ended_at/],
    ['its form answers', /delete from form_answers/],
    ['its addresses', /delete from blog_paths/],
    ['its terminal session', /update term_sessions set ended_at/],
    ['who it was shared with', /delete from space_members/],
    ['its links', /delete from space_links/],
    ['who asked for it', /delete from space_requests/],
    ['its guests’ places', /delete from guest_members/],
    ['a guest with nothing left', /delete from guests/],
    ['the row', /update notes set size = 0/],
  ])('at %s leaves it to purge again', async (_, sql) => {
    const id = await held()
    const [before, whole] = [row(id), remaining(id)]
    const body = (await env.NOTES.get(bodyOf(id)))?.size
    const recovered = failing(sql)
    expect(await purge(id)).toBe(500)
    expect(row(id)).toEqual(before)
    expect((await ask('GET', '/v1/trash')).json.notes.map((one: { id: string }) => one.id)).toEqual([id])
    expect((await env.NOTES.get(bodyOf(id)))?.size).toBe(body)
    expect(env.keys()).toContain(versionOf(id))
    expect(remaining(id)).toEqual(whole)
    recovered()
    expect(await purge(id)).toBe(200)
    expect(remaining(id)).toEqual(NOTHING)
    expect(row(id)).toEqual(TOMBSTONE)
    expect(env.keys()).not.toContain(bodyOf(id))
    expect(env.keys()).not.toContain(versionOf(id))
    expect(leftover(`rooms/${id}`)).toBe(1)
    expect(count('unused_blobs where hash = ?', HASH) + count('blobs where hash = ?', HASH)).toBeLessThanOrEqual(1)
  })
  test('takes its words too, and leaves nothing to come back for', async () => {
    const id = await held()
    expect(Object.values(remaining(id))).not.toContain(0)
    expect(await purge(id)).toBe(200)
    expect(remaining(id)).toEqual(NOTHING)
    expect(leftover(`words/${id}`)).toBe(0)
  })
  test('stands when only its words cannot go, and the sweep comes back for them', async () => {
    const id = await held()
    const recovered = failing(/delete from note_search/)
    expect(await purge(id)).toBe(200)
    expect(row(id)).toEqual(TOMBSTONE)
    expect(remaining(id)).toEqual({ ...NOTHING, search: 1 })
    expect(leftover(`words/${id}`)).toBe(1)
    await sweepLeftovers(env)
    expect(env.keys()).not.toContain(bodyOf(id))
    expect([leftover(`words/${id}`), leftover(`rooms/${id}`)]).toEqual([1, 0])
    recovered()
    await sweepLeftovers(env)
    expect([remaining(id).search, leftover(`words/${id}`)]).toEqual([0, 0])
  })
  test('takes no bytes on a batch that says it did not land', async () => {
    const id = await held()
    const real = env.DB.batch.bind(env.DB)
    env.DB.batch = (async (statements: D1PreparedStatement[]) => {
      const answers = await real(statements)
      if (statements.length < 10) return answers
      return answers.map((one, at) => (at === 3 ? { ...one, success: false } : one))
    }) as typeof env.DB.batch
    expect(await purge(id)).toBe(500)
    expect(env.keys()).toEqual(expect.arrayContaining([bodyOf(id), versionOf(id)]))
  })
  test('fits what a note with every picture it can hold stopped using', async () => {
    const id = await held()
    const picture = env.db.prepare('insert into note_pictures (note_id, hash) values (?, ?)')
    env.db.exec('begin')
    for (let at = 0; at < 40_000; at++) picture.run(id, String(at).padStart(64, '0'))
    env.db.exec('commit')
    let widest = 0
    const real = env.DB.prepare.bind(env.DB)
    env.DB.prepare = (text: string) => {
      const statement = real(text)
      const bind = statement.bind.bind(statement)
      statement.bind = (...args: unknown[]) => {
        for (const one of args) if (typeof one === 'string') widest = Math.max(widest, one.length)
        return bind(...args)
      }
      return statement
    }
    expect(await purge(id)).toBe(200)
    expect(widest).toBeLessThanOrEqual(2_000_000)
    expect(count("unused_blobs where hash like '0%'")).toBeGreaterThan(39_000)
  })
  test('bytes the bucket would not give up go at the next sweep', async () => {
    const id = await held()
    const recovered = bucketFails()
    expect(await purge(id)).toBe(200)
    expect(row(id)).toEqual(TOMBSTONE)
    expect(remaining(id)).toEqual(NOTHING)
    expect(env.keys()).toEqual(expect.arrayContaining([bodyOf(id), versionOf(id)]))
    recovered()
    await sweepLeftovers(env)
    for (const key of [bodyOf(id), versionOf(id), `crdt/${id}`]) expect(env.keys()).not.toContain(key)
  })
  test('nor does telling a machine what ended take the purge back', async () => {
    const id = await held()
    env.justBefore(/insert into machine_events/, () => {
      throw new Error(DOWN)
    })
    expect(await purge(id)).toBe(200)
    expect(remaining(id)).toEqual(NOTHING)
  })
  test.each([
    [
      'emptying the trash goes on past one that failed, and says so',
      async () => (await ask('DELETE', '/v1/trash')).status,
    ],
    [
      'the nightly job goes on past one that failed, and the next night finishes it',
      () => purgeExpired(env, Date.now()),
    ],
  ])('%s', async (_, empty) => {
    const stuck = await held('Stuck.md')
    const fine = await held('Fine.md')
    env.db.exec('update notes set deleted_at = 1 where deleted = 1')
    const recovered = failing(/delete from form_answers/, stuck)
    expect(await empty()).not.toBe(200)
    expect(remaining(fine)).toEqual(NOTHING)
    expect(row(stuck).deleted_at).toBe(1)
    recovered()
    expect(await empty()).not.toBe(500)
    expect(remaining(stuck)).toEqual(NOTHING)
  })
})
describe('a note deleted again', () => {
  const whole = (id: string) => env.db.prepare('select deleted, deleted_at, version from notes where id = ?').get(id)
  test('keeps the days it already had in Recently deleted', async () => {
    const id = await make('Old.md', 'x')
    await drop(id)
    env.db.prepare('update notes set deleted_at = 1 where id = ?').run(id)
    const before = whole(id)
    expect(before).toMatchObject({ deleted: 1, deleted_at: 1 })
    expect((await drop(id)).status).toBe(200)
    expect(whole(id)).toEqual(before)
  })
  test('once purged, stays a tombstone and never comes back to Recently deleted', async () => {
    const id = await make('Old.md', 'x')
    await drop(id)
    await purge(id)
    const before = whole(id)
    expect(before).toMatchObject({ deleted_at: null })
    await drop(id)
    expect(whole(id)).toEqual(before)
    expect((await ask('POST', `/v1/trash/notes/${id}/restore`)).status).toBe(404)
  })
})
describe('an id made by another space', () => {
  test('is not made again in this one', async () => {
    const id = await make('Live.md', 'still here\n')
    expect(await createUnder(await anotherAccount(), id)).toMatchObject({ refused: 'gone' })
  })
  test('is not made again as a folder, and the rest of the batch still applies', async () => {
    const mine = await anotherAccount()
    const folder = (id: string) => ({ op: `op-${id}`, t: 'mkdir', id, parent: null, name: id, seen: 0 })
    await ops([folder('mine')], mine.token, mine.space)
    await prepare()
    const { status, json } = await ops([{ ...folder('mine'), op: 'theirs' }, folder('fine')])
    expect(status).toBe(200)
    expect(json.results).toMatchObject([{ refused: 'gone' }, { id: 'fine' }])
  })
  test('while a create this space already answered is answered the same again', async () => {
    const other = await anotherAccount()
    const first = await createUnder(other, 'mine-1', 'op-once')
    expect(first).not.toHaveProperty('refused')
    expect(await createUnder(other, 'mine-1', 'op-once')).toEqual(first)
  })
})
describe('what a purge stops paying for', () => {
  const used = async () => (await ask<{ used: number }>('GET', '/v1/usage')).json.used
  test('a file of a space purged for good', async () => {
    await prepare()
    const before = await used()
    const raw = new TextEncoder().encode('x'.repeat(5000))
    const hash = shaOf(raw)
    const headers = { 'content-type': 'application/octet-stream' }
    await call(env, `/v2/blobs/${hash}`, { method: 'PUT', token, raw, headers })
    const made = { op: 'f1', t: 'create', id: 'file_1', kind: 'file', parent: null, name: 'a.bin', seen: 0 }
    await ops([{ ...made, hash, size: 5000 }])
    expect(await used()).toBe(before + 5000)
    await ops([{ op: 'd1', t: 'delete', id: 'file_1', seen: 999 }])
    await ask('DELETE', `/v1/spaces/${space}`)
    expect((await ask('DELETE', `/v1/trash/spaces/${space}`)).status).toBe(200)
    expect(await used()).toBe(before)
    expect(env.keys()).not.toContain(`blobs/${hash}`)
  })
  test('a picture of a note purged for good, and not one another note still shows', async () => {
    const gone = await upload('only in the purged note')
    const both = await upload('in both notes')
    const id = await make('A.md', shown(gone, both))
    await make('B.md', shown(both))
    await drop(id)
    expect(await purge(id)).toBe(200)
    expect([await stored(env, gone), await stored(env, both)]).toEqual([404, 200])
  })
  test('keeps a picture an unread note of its own might show, and asks again later', async () => {
    const hash = await upload('maybe somewhere else')
    const id = await make('A.md', shown(hash))
    const old = await make('Old.md', 'x')
    const readAt = (rev: number) => env.db.prepare('update notes set front_rev = ? where id = ?').run(rev, old)
    readAt(1)
    await drop(id)
    await purge(id)
    expect(await stored(env, hash)).toBe(200)
    expect(env.db.prepare('select hash from unused_blobs').all()).toEqual([{ hash }])
    readAt(FRONT_REV)
    expect(await sweepUnused(env, NIGHTLY, Date.now() + GRACE)).toBe(1)
    expect(await stored(env, hash)).toBe(404)
  })
  test('a notebook’s paper', async () => {
    const before = await used()
    const id = await make('L.pages', '{}')
    const hash = await upload('%PDF-1.4\npurged\n%%EOF\n', 'application/pdf')
    await ask('PUT', `/v1/notes/${id}/paper`, { hash })
    await drop(id)
    expect(await purge(id)).toBe(200)
    expect(await used()).toBe(before)
  })
  test('reads the unread notes once for everything a sweep asks about', async () => {
    const other = await signIn(env, 'other@example.com')
    const theirs = await makeSpace('Big', other)
    await joined(env, other, theirs, 'owner@example.com', 'write', { as: token })
    const unread = { space_id: theirs, updated_at: 1, size: 5, hash: 'h', front_rev: 1 }
    for (let at = 0; at < 260; at++) insert('notes', { ...unread, id: `old${at}`, path: `old${at}.md`, seq: 1000 + at })
    const hashes: string[] = []
    for (let at = 0; at < 25; at++) hashes.push(await upload(`picture ${at}`))
    const id = await make('P.md', shown(...hashes))
    await drop(id)
    const bucket = env.NOTES as unknown as { get: (...asked: unknown[]) => unknown }
    const real = bucket.get.bind(bucket)
    let gets = 0
    bucket.get = (...asked: unknown[]) => {
      if (String(asked[0]).startsWith('spaces/')) gets += 1
      return real(...asked)
    }
    expect(await purge(id)).toBe(200)
    expect(gets).toBeLessThanOrEqual(251)
  })
})
describe('a picture nothing shows any more', () => {
  const holds = (hash: string) => count('blobs where hash = ?', hash)
  const listed = () => count('unused_blobs')
  const night = (after = 0) => purgeExpired(env, Date.now() + after)
  const versionsGone = () => sweepVersions(env, Date.now() + 2 * GRACE)
  const daysAgo = (many: number) => env.db.prepare('update unused_blobs set since = since - ?').run(many * DAY)
  async function purgedAtNight(id: string): Promise<void> {
    await drop(id)
    env.db.prepare('update notes set deleted_at = 1 where id = ?').run(id)
    await night()
  }
  async function rewritten(id: string, content: string): Promise<void> {
    const note = env.db.prepare('select * from notes where id = ?').get(id) as Note
    expect(await saveNote(env, note, content)).not.toBeNull()
  }
  const goesAfter = async (hash: string, grace: number) => {
    await night(grace - DAY)
    expect(holds(hash)).toBe(1)
    await night(grace)
    expect([holds(hash), listed()]).toEqual([0, 0])
  }
  const staysAfter = async (hash: string, after: number) => {
    await night(after)
    expect([holds(hash), listed()]).toEqual([1, 0])
  }
  let hash: string
  let id: string
  beforeEach(async () => {
    hash = await upload('one')
    id = await make('A.md', shown(hash))
  })
  test('stays the night its last note goes, and goes once the grace has passed', async () => {
    await purgedAtNight(id)
    expect(await stored(env, hash)).toBe(200)
    await goesAfter(hash, GRACE)
    expect(await stored(env, hash)).toBe(404)
  })
  test('stays when a note shows it again inside the grace', async () => {
    await purgedAtNight(id)
    daysAgo(20)
    await make('B.md', shown(hash))
    await staysAfter(hash, 15 * DAY)
  })
  test('waits the grace from the last time a note let go of it', async () => {
    await purgedAtNight(id)
    daysAgo(20)
    await purgedAtNight(await make('B.md', shown(hash)))
    await goesAfter(hash, GRACE)
  })
  test('a delete forever lets go at once of what it deleted, and not of what waits out its grace', async () => {
    await purgedAtNight(id)
    daysAgo(1)
    const deleted = await upload('deleted')
    const second = await make('B.md', shown(deleted))
    await drop(second)
    expect(await purge(second)).toBe(200)
    expect([holds(deleted), holds(hash), listed()]).toEqual([0, 1, 1])
  })
  test('goes once the grace has passed after a note that stays stops showing it', async () => {
    await rewritten(id, 'no picture now\n')
    await versionsGone()
    expect(listed()).toBe(1)
    await goesAfter(hash, GRACE)
  })
  test('stays when another note still shows it', async () => {
    await make('B.md', shown(hash))
    await rewritten(id, 'gone here\n')
    await versionsGone()
    await staysAfter(hash, GRACE)
  })
  test('stays when the note shows it again inside the grace', async () => {
    await rewritten(id, 'gone for now\n')
    await versionsGone()
    daysAgo(20)
    await rewritten(id, `back again ${shown(hash)}\n`)
    await staysAfter(hash, GRACE)
  })
  test('stays while a saved version shows it, and goes a grace after that version goes', async () => {
    await rewritten(id, 'gone from the note\n')
    await night(GRACE)
    expect([holds(hash), listed()]).toEqual([1, 1])
    await versionsGone()
    await goesAfter(hash, 2 * GRACE)
  })
  describe('and a device that was away', () => {
    const phoneSeen = (at: number) =>
      env.db
        .prepare(
          `insert into devices (id, user_id, name, platform, created_at, last_seen_at)
           values ('phone', (select user_id from spaces where id = ?1), 'Phone', 'ios', ?2, ?2)
           on conflict(id) do update set last_seen_at = excluded.last_seen_at`,
        )
        .run(space, at)
    beforeEach(async () => {
      phoneSeen(Date.now() - DAY)
      await rewritten(id, 'gone while the phone sleeps\n')
      await versionsGone()
    })
    test('waits for one not seen since it was let go of', async () => {
      await night(GRACE)
      expect([holds(hash), listed()]).toEqual([1, 1])
      phoneSeen(Date.now() + DAY)
      await night(GRACE + DAY)
      expect(holds(hash)).toBe(0)
    })
    test('stops waiting for one away longer than devices count', async () => {
      await night(DEVICES_COUNT_FOR)
      expect(holds(hash)).toBe(0)
    })
  })
})
