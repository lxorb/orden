import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { type PullResponse, type PushResponse, seedUpdate } from '@orden/sync-core'
import { receive, syncStep1, syncUpdate, TEXT } from '@orden/rooms'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { sweepChats } from '../src/sync-server-chats/src/chats/sweep'
import { fillFronts } from '../src/sync-server-engine/src/site/fill'
import { sweepLeftovers } from '../src/sync-server-engine/src/leftovers'
import { saveNote } from '../src/sync-server-engine/src/notes'
import { purgeExpired } from '../src/sync-server-engine/src/trash'
import { DEVICES_COUNT_FOR, GRACE, NIGHTLY, sweepUnused } from '../src/sync-server-engine/src/unused'
import { FRONT_REV } from '../src/sync-server/src/site/front'
import type { Note } from '../src/sync-server/src/types'
import { sweepVersions } from '../src/sync-server/src/versions'
import { call, joined, signIn, stored, type TestEnv, testEnv, pastGuest } from './harness'
import { FakeSocket } from './room'
import { framed, type Live, live } from './sync2'

let env: TestEnv
let rooms: Live
let token: string
let space: string
beforeEach(async () => {
  env = testEnv()
  rooms = live(env)
  token = await signIn(env, 'owner@example.com')
  space = (await call(env, '/v1/spaces', { token, body: { name: 'Secrets' } })).json.space.id
})
afterEach(() => env.close())
async function heldInARoom(path: string, text: string, typed: string): Promise<string> {
  const id = (await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content: text } })).json.note.id
  await call(env, `/v2/spaces/${space}/prepare`, { token, method: 'POST' })
  const doc = new Y.Doc()
  Y.applyUpdateV2(doc, seedUpdate(id, 1, text))
  const base = Y.encodeStateVector(doc)
  doc.getText(TEXT).insert(0, typed)
  const update = Y.encodeStateAsUpdateV2(doc, base)
  const { value } = await framed<PushResponse>(env, '/v2/docs/push', token, {
    docs: [{ id, push: `owner-${id}`, epoch: 1, seq: 1, base, update, at: 1 }],
  })
  expect(value.docs[0]).toMatchObject({ ok: true })
  await rooms.settle()
  return id
}
async function anotherAccount(): Promise<{ token: string; space: string }> {
  const other = await signIn(env, 'other@example.com')
  const theirs = (await call(env, '/v1/spaces', { token: other, body: { name: 'Mine' } })).json.space.id
  await call(env, `/v2/spaces/${theirs}/prepare`, { token: other, method: 'POST' })
  return { token: other, space: theirs }
}
function createUnder(as: { token: string; space: string }, id: string, op = `make-${id}`) {
  return call<{ results: Record<string, unknown>[] }>(env, `/v2/spaces/${as.space}/ops`, {
    token: as.token,
    body: { ops: [{ op, t: 'create', id, kind: 'note', parent: null, name: 'Mine.md', seen: 0 }] },
  })
}
function kept(id: string): number {
  return rooms.of(id).state.kept.size
}
describe('a space purged from Recently deleted', () => {
  async function purged(): Promise<string> {
    const id = await heldInARoom('Secret.md', 'one\nTOP SECRET\n', 'x')
    expect(kept(id)).toBeGreaterThan(0)
    await call(env, `/v1/spaces/${space}`, { method: 'DELETE', token })
    expect((await call(env, `/v1/trash/spaces/${space}`, { method: 'DELETE', token })).status).toBe(200)
    return id
  }
  test('lets nobody else make a note under one of its ids', async () => {
    const id = await purged()
    const other = await anotherAccount()
    const made = await createUnder(other, id)
    expect(made.status).toBe(200)
    expect(made.json.results[0]).toMatchObject({ refused: 'gone' })
    const doc = new Y.Doc()
    doc.getText(TEXT).insert(0, 'y')
    const { value } = await framed<PushResponse>(env, '/v2/docs/push', other.token, {
      docs: [
        {
          id,
          push: 'other-1',
          epoch: 1,
          seq: 0,
          base: new Uint8Array([0]),
          update: Y.encodeStateAsUpdateV2(doc),
          at: 1,
        },
      ],
    })
    expect(value.docs[0]).toMatchObject({ refused: 'gone' })
    expect(JSON.stringify(value)).not.toContain('SECRET')
  })
  test('empties its notes’ rooms, and frees an id only once its room is empty', async () => {
    const id = await purged()
    expect(env.db.prepare('select id from retired_notes').all()).toEqual([{ id }])
    await sweepLeftovers(env)
    expect(kept(id)).toBe(0)
    expect(env.db.prepare('select count(*) as many from retired_notes').get()).toEqual({ many: 0 })
  })
  test('writes down the bodies of its notes’ versions', async () => {
    const id = await purged()
    const listed = env.db.prepare("select what from leftovers where what like 'versions/%'").all() as { what: string }[]
    expect(listed.length).toBeGreaterThan(0)
    expect(env.db.prepare('select count(*) as many from note_versions where note_id = ?').get(id)).toEqual({ many: 0 })
  })
  test('takes away who it was shared with, and a guest that was in nothing else', async () => {
    await call(env, `/v1/spaces/${space}/share/link`, { method: 'PUT', token, body: { role: 'read', mode: 'open' } })
    const guest = await pastGuest(env, space, 'read')
    expect((await call(env, '/v1/me', { token: guest.token })).status).toBe(200)
    await purged()
    for (const table of ['space_members', 'space_links', 'space_requests', 'guest_members']) {
      expect(env.db.prepare(`select count(*) as many from ${table} where space_id = ?`).get(space), table).toEqual({
        many: 0,
      })
    }
    expect((await call(env, '/v1/me', { token: guest.token })).status).toBe(401)
  })
  test('ends its chats', async () => {
    env.db.prepare("insert into chats (id, space_id, created_at) values ('c_space', ?, 1)").run(space)
    await purged()
    expect(env.db.prepare("select ended_at from chats where id = 'c_space'").get()).not.toEqual({
      ended_at: null,
    })
  })
})
describe('a note purged from Recently deleted', () => {
  async function purged(): Promise<string> {
    const id = await heldInARoom('Secret.md', 'one\nPURGE ME\n', 'x')
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    expect((await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })).status).toBe(200)
    return id
  }
  test('is not pulled from its room, by anybody', async () => {
    const id = await purged()
    const { value } = await framed<PullResponse>(env, '/v2/docs/pull', token, {
      docs: [{ id, epoch: 1, sv: new Uint8Array([0]) }],
    })
    expect(value.docs[0]).toMatchObject({ refused: 'gone' })
    expect(JSON.stringify(value)).not.toContain('PURGE')
  })
  test('leaves none of its words in its row, not even by a fill that had read them before', async () => {
    const id = await purged()
    const row = () => env.db.prepare('select front, hash from notes where id = ?').get(id)
    expect(row()).toEqual({ front: null, hash: '' })
    env.db.prepare("update notes set deleted = 0, hash = 'read' where id = ?").run(id)
    env.justBefore(/update notes set front = \?/, () => {
      env.db.prepare("update notes set deleted = 1, hash = '' where id = ?").run(id)
    })
    await fillFronts(env)
    expect(row()).toEqual({ front: null, hash: '' })
  })
  test('has its room emptied at once, and the sweep still names it', async () => {
    const id = await purged()
    expect(kept(id)).toBe(0)
    expect(env.db.prepare('select what from leftovers where what = ?').get(`rooms/${id}`)).toEqual({
      what: `rooms/${id}`,
    })
    await sweepLeftovers(env)
    expect(kept(id)).toBe(0)
  })
  test('keeps its id, so nobody makes a note under it - not even its own space', async () => {
    const id = await purged()
    await sweepLeftovers(env)
    expect((await createUnder({ token, space }, id)).json.results[0]).toMatchObject({
      refused: 'gone',
    })
    expect((await createUnder(await anotherAccount(), id)).json.results[0]).toMatchObject({
      refused: 'gone',
    })
  })
  test('ends the chat its file opened at the nightly sweep', async () => {
    const id = await heldInARoom('Talk.md', 'one\n', 'x')
    env.db.prepare("insert into chats (id, space_id, file_id, created_at) values ('c_file', ?, ?, 1)").run(space, id)
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    const ended = () =>
      (
        env.db.prepare("select ended_at from chats where id = 'c_file'").get() as {
          ended_at: number | null
        }
      ).ended_at
    expect(ended()).toBeNull()
    await sweepChats(env, Date.now())
    expect(ended()).not.toBeNull()
  })
})
describe('a write to a note purged since it was read', () => {
  test.each([
    ['on sync v1', false],
    ['on sync v2', true],
  ])('is answered as a note that is not there, %s', async (_, v2) => {
    const id = (
      await call(env, `/v1/spaces/${space}/notes`, {
        token,
        body: { path: 'Gone.md', content: 'secret words' },
      })
    ).json.note.id
    if (v2) await call(env, `/v2/spaces/${space}/prepare`, { token, method: 'POST' })
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    const { version } = env.db.prepare('select version from notes where id = ?').get(id) as {
      version: number
    }
    const put = await call(env, `/v1/notes/${id}`, {
      token,
      method: 'PUT',
      body: { content: 'edited offline', baseVersion: version },
    })
    expect(put.status).toBe(404)
    expect(env.db.prepare('select deleted, deleted_at from notes where id = ?').get(id)).toEqual({
      deleted: 1,
      deleted_at: null,
    })
    expect((await call(env, `/v1/notes/${id}`, { token })).status).toBe(404)
  })
})
describe('a room erased while its object lives', () => {
  test('hands the next socket none of its words, and opens again', async () => {
    const id = await heldInARoom('Gone.md', 'TOP SECRET\n', 'more ')
    const { room, state } = rooms.of(id)
    const join = { noteId: id, spaceId: space, kind: 'words' as const }
    const enter = async () => {
      const socket = new FakeSocket()
      const doc = new Y.Doc()
      const awareness = new Awareness(doc)
      const say = async (message: Uint8Array) => {
        await room.webSocketMessage(socket as unknown as WebSocket, message.slice().buffer)
        await state.idle()
        for (const one of socket.take()) {
          const answer = receive(one, doc, awareness, 'room')
          if (answer) await say(answer)
        }
      }
      await room.enter(socket as unknown as WebSocket, join)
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
    await env.NOTES.delete(`spaces/${space}/${id}`)
    env.db.prepare("update notes set epoch = 0, epoch_base = '', hash = '', size = 0 where id = ?").run(id)
    const next = await enter()
    expect(next.socket.closed).toBe(false)
    expect(next.words()).toBe('')
    await next.type('fresh\n')
    await rooms.settle()
    expect(await (await env.NOTES.get(`spaces/${space}/${id}`))?.text()).toBe('fresh\n')
  })
})
describe('a note restored and purged at once', () => {
  interface Row {
    deleted: number
    deleted_at: number | null
    hash: string
    size: number
  }
  const row = (id: string) =>
    env.db.prepare('select deleted, deleted_at, hash, size from notes where id = ?').get(id) as Row
  function beforeNextBatch(work: () => Promise<unknown>) {
    const real = env.DB.batch.bind(env.DB)
    let waiting = true
    env.DB.batch = async (statements: D1PreparedStatement[]) => {
      if (waiting) {
        waiting = false
        await work()
      }
      return await real(statements)
    }
  }
  async function deleted(path: string): Promise<string> {
    const id = await heldInARoom(path, 'one\nKEEP ME\n', 'x')
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    return id
  }
  async function deletedOnV1(path: string): Promise<string> {
    const id = (await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content: 'KEEP ME' } })).json.note
      .id
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    return id
  }
  test('the restore first, as the purge is starting: it stays, whole', async () => {
    const id = await deleted('Both.md')
    const before = row(id)
    env.justBefore(/select kind, hash, paper, front_rev, size/, () => {
      env.db.prepare('update notes set deleted = 0, deleted_at = null where id = ?').run(id)
    })
    const purge = await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    expect(purge.status).toBe(404)
    expect(row(id)).toMatchObject({ deleted: 0, hash: before.hash, size: before.size })
    expect(env.keys()).toContain(`spaces/${space}/${id}`)
    expect((await call(env, `/v1/notes/${id}`, { token })).json.content).toContain('KEEP ME')
    await sweepLeftovers(env)
    expect(env.keys()).toContain(`spaces/${space}/${id}`)
    expect((await call(env, `/v1/notes/${id}`, { token })).json.content).toContain('KEEP ME')
  })
  test('the purge first, under a tree batch: the note stays gone', async () => {
    const id = await deleted('Both.md')
    beforeNextBatch(() => call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token }))
    const answer = await call<{ results: Record<string, unknown>[] }>(env, `/v2/spaces/${space}/ops`, {
      token,
      body: { ops: [{ op: 'back', t: 'restore', id, seen: 1_000_000 }] },
    })
    expect(answer.status).toBe(200)
    expect(answer.json.results[0]).toMatchObject({ refused: 'gone' })
    expect(row(id)).toMatchObject({ deleted: 1, deleted_at: null, hash: '', size: 0 })
  })
  test('the purge first, under Recently deleted’s restore: the same', async () => {
    const id = await deleted('Both.md')
    beforeNextBatch(() => call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token }))
    const back = await call(env, `/v1/trash/notes/${id}/restore`, { method: 'POST', token })
    expect(back.status).toBe(404)
    expect(row(id)).toMatchObject({ deleted: 1, deleted_at: null, hash: '', size: 0 })
  })
  test('and on a v1 tree, whose restore is a row written by path', async () => {
    const id = await deletedOnV1('Old.md')
    beforeNextBatch(() => call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token }))
    const back = await call(env, `/v1/trash/notes/${id}/restore`, { method: 'POST', token })
    expect(back.status).toBe(404)
    expect(row(id)).toMatchObject({ deleted: 1, deleted_at: null, hash: '', size: 0 })
  })
  test('a batch sent after the purge is refused too', async () => {
    const id = await deleted('Both.md')
    await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    const answer = await call<{ results: Record<string, unknown>[] }>(env, `/v2/spaces/${space}/ops`, {
      token,
      body: { ops: [{ op: 'back', t: 'restore', id, seen: 1_000_000 }] },
    })
    expect(answer.json.results[0]).toMatchObject({ refused: 'gone' })
    expect(row(id)).toMatchObject({ deleted: 1, hash: '' })
  })
  test('bytes the bucket would not give up go at the next sweep', async () => {
    const id = await deleted('Stuck.md')
    const bucket = env.NOTES as unknown as { delete(keys: string | string[]): Promise<void> }
    const real = bucket.delete.bind(bucket)
    let failing = true
    bucket.delete = (keys) => {
      if (!failing || !keys.includes(`spaces/${space}/${id}`)) return real(keys)
      failing = false
      return Promise.reject(new Error('the bucket is not answering'))
    }
    const purge = await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    expect(purge.status).toBe(200)
    expect(row(id)).toMatchObject({ deleted: 1, deleted_at: null, hash: '' })
    expect(env.keys()).toContain(`spaces/${space}/${id}`)
    await sweepLeftovers(env)
    expect(env.keys()).not.toContain(`spaces/${space}/${id}`)
    expect(env.keys()).not.toContain(`crdt/${id}`)
  })
})
describe('a purge the database fails part way', () => {
  const HASH = 'c'.repeat(64)
  async function held(path = 'Held.md'): Promise<string> {
    const id = await heldInARoom(path, 'one\nKEEP ME\n', 'x')
    const at = 1
    const run = (sql: string, ...args: (string | number)[]) => {
      env.db.prepare(sql).run(...args)
    }
    run(
      `insert into note_search (note_id, space_id, path, title, body) values (?, ?, ?, 'T', 'WORDS')`,
      id,
      space,
      path,
    )
    run(
      `insert into push_reminders (note_id, id, user_id, space_id, at, title, body, path, hash, line)
       values (?, 'r', 'u', ?, ?, 'TASK', 'TASK', ?, 'h', 1)`,
      id,
      space,
      at,
      path,
    )
    run('insert into note_pictures (note_id, hash) values (?, ?)', id, HASH)
    run(
      `insert into note_versions (note_id, at, hash, size, by, held) values (?, ?, ?, 1, '', 0)`,
      id,
      at,
      versionOf(id),
    )
    await env.NOTES.put(`versions/${versionOf(id)}`, 'OLD WORDS')
    run(
      `insert into form_answers (id, space_id, note_id, at, answers, bytes) values (?, ?, ?, ?, '{}', 2)`,
      `form-${id}`,
      space,
      id,
      at,
    )
    run('insert into blog_paths (space_id, slug, note_id, at) values (?, ?, ?, ?)', space, `old-${id}`, id, at)
    run(
      `insert into space_members (space_id, email, item, role, created_at) values (?, 'm@example.com', ?, 'read', ?)`,
      space,
      id,
      at,
    )
    run(
      `insert into space_links (space_id, item, token, role, mode, created_at) values (?, ?, ?, 'read', 'open', ?)`,
      space,
      id,
      `token-${id}`,
      at,
    )
    run(
      `insert into space_requests (space_id, email, item, role, created_at) values (?, 'q@example.com', ?, 'read', ?)`,
      space,
      id,
      at,
    )
    run('insert into once_shared (space_id, item, at) values (?, ?, ?)', space, id, at)
    run(`insert into guests (id, name, created_at) values (?, 'Owl', ?)`, `guest-${id}`, at)
    run(
      `insert into guest_members (space_id, guest_id, item, role, joined_at, created_at) values (?, ?, ?, 'read', ?, ?)`,
      space,
      `guest-${id}`,
      id,
      at,
      at,
    )
    run(
      `insert into term_sessions (term, machine, session, user_id, created_at) values (?, 'machine', ?, 'u', ?)`,
      id,
      `session-${id}`,
      at,
    )
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    return id
  }
  const versionOf = (id: string) => createHash('sha256').update(id).digest('hex')
  const count = (sql: string, ...args: string[]) => (env.db.prepare(sql).get(...args) as { held: number }).held
  const remaining = (id: string) => ({
    search: count('select count(*) as held from note_search where note_id = ?', id),
    reminders: count('select count(*) as held from push_reminders where note_id = ?', id),
    pictures: count('select count(*) as held from note_pictures where note_id = ?', id),
    versions: count('select count(*) as held from note_versions where note_id = ?', id),
    answers: count('select count(*) as held from form_answers where note_id = ?', id),
    paths: count('select count(*) as held from blog_paths where note_id = ?', id),
    members: count('select count(*) as held from space_members where item = ?', id),
    links: count('select count(*) as held from space_links where item = ?', id),
    requests: count('select count(*) as held from space_requests where item = ?', id),
    invited: count('select count(*) as held from guest_members where item = ?', id),
    guests: count('select count(*) as held from guests where id = ?', `guest-${id}`),
    once: count('select count(*) as held from once_shared where item = ?', id),
    terms: count('select count(*) as held from term_sessions where term = ? and ended_at is null', id),
  })
  const nothing = {
    search: 0,
    reminders: 0,
    pictures: 0,
    versions: 0,
    answers: 0,
    paths: 0,
    members: 0,
    links: 0,
    requests: 0,
    invited: 0,
    guests: 0,
    once: 0,
    terms: 0,
  }
  function failing(sql: RegExp, only?: string): () => void {
    const prepare = env.DB.prepare.bind(env.DB)
    let down = true
    env.DB.prepare = (text: string) => {
      const statement = prepare(text)
      if (!sql.test(text)) return statement
      const bind = statement.bind.bind(statement)
      const run = statement.run.bind(statement)
      let named = only === undefined
      statement.bind = (...args: unknown[]) => {
        named ||= args.some((one) => typeof one === 'string' && one.includes(only ?? ''))
        return bind(...args)
      }
      statement.run = (...args: []) => (down && named ? Promise.reject(new Error('D1 is not answering')) : run(...args))
      return statement
    }
    return () => {
      down = false
    }
  }
  test.each([
    ['who once held it', /delete from once_shared/],
    ['its reminders', /delete from push_reminders/],
    ['its pictures', /delete from note_pictures/],
    ['its versions', /delete from note_versions/],
    ['the blobs it stops using', /insert into unused_blobs/],
    ['what is left in the bucket and the room', /insert or ignore into leftovers/],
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
    const before = env.db.prepare('select hash, size from notes where id = ?').get(id)
    const whole = remaining(id)
    const body = (await env.NOTES.get(`spaces/${space}/${id}`))?.size
    const recovered = failing(sql)
    const first = await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    expect(first.status).toBe(500)
    expect(env.db.prepare('select hash, size from notes where id = ?').get(id)).toEqual(before)
    expect((await call(env, '/v1/trash', { token })).json.notes.map((one: { id: string }) => one.id)).toEqual([id])
    expect((await env.NOTES.get(`spaces/${space}/${id}`))?.size).toBe(body)
    expect(await env.NOTES.get(`versions/${versionOf(id)}`)).not.toBe(null)
    expect(remaining(id)).toEqual(whole)
    recovered()
    const second = await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    expect(second.status).toBe(200)
    expect(remaining(id)).toEqual(nothing)
    expect(env.db.prepare('select deleted, deleted_at, hash, size from notes where id = ?').get(id)).toEqual({
      deleted: 1,
      deleted_at: null,
      hash: '',
      size: 0,
    })
    expect(env.keys()).not.toContain(`spaces/${space}/${id}`)
    expect(env.keys()).not.toContain(`versions/${versionOf(id)}`)
    expect(count('select count(*) as held from leftovers where what = ?', `rooms/${id}`)).toBe(1)
    expect(
      count('select count(*) as held from unused_blobs where hash = ?', HASH) +
        count('select count(*) as held from blobs where hash = ?', HASH),
    ).toBeLessThanOrEqual(1)
  })
  describe('its words, which are not worth holding the rest up for', () => {
    const wordsLeft = (id: string) => count('select count(*) as held from leftovers where what = ?', `words/${id}`)
    test('go with it when they can, and leave nothing to come back for', async () => {
      const id = await held()
      expect((await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })).status).toBe(200)
      expect(remaining(id)).toEqual(nothing)
      expect(wordsLeft(id)).toBe(0)
    })
    test('and when they cannot, the purge stands and the sweep comes back', async () => {
      const id = await held()
      const recovered = failing(/delete from note_search/)
      expect((await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })).status).toBe(200)
      expect(env.db.prepare('select deleted_at, hash from notes where id = ?').get(id)).toEqual({
        deleted_at: null,
        hash: '',
      })
      expect(remaining(id).search).toBeGreaterThan(0)
      expect(wordsLeft(id)).toBe(1)
      await sweepLeftovers(env)
      expect(wordsLeft(id)).toBe(1)
      expect(env.keys()).not.toContain(`spaces/${space}/${id}`)
      expect(count('select count(*) as held from leftovers where what = ?', `rooms/${id}`)).toBe(0)
      recovered()
      await sweepLeftovers(env)
      expect(remaining(id).search).toBe(0)
      expect(wordsLeft(id)).toBe(0)
    })
  })
  test('takes no bytes on a batch that says it did not land', async () => {
    const id = await held()
    const real = env.DB.batch.bind(env.DB)
    env.DB.batch = (async (statements: D1PreparedStatement[]) => {
      const answers = await real(statements)
      if (statements.length < 10) return answers
      return answers.map((one, at) => (at === 3 ? { ...one, success: false } : one))
    }) as typeof env.DB.batch
    const purge = await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    expect(purge.status).toBe(500)
    expect(env.keys()).toContain(`spaces/${space}/${id}`)
    expect(env.keys()).toContain(`versions/${versionOf(id)}`)
  })
  test('fits what a note with every picture it can hold stopped using', async () => {
    const id = await held()
    const insert = env.db.prepare('insert into note_pictures (note_id, hash) values (?, ?)')
    env.db.exec('begin')
    for (let at = 0; at < 40_000; at++) insert.run(id, String(at).padStart(64, '0'))
    env.db.exec('commit')
    let widest = 0
    const prepare = env.DB.prepare.bind(env.DB)
    env.DB.prepare = (text: string) => {
      const statement = prepare(text)
      const bind = statement.bind.bind(statement)
      statement.bind = (...args: unknown[]) => {
        for (const one of args) if (typeof one === 'string') widest = Math.max(widest, one.length)
        return bind(...args)
      }
      return statement
    }
    expect((await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })).status).toBe(200)
    expect(widest).toBeLessThanOrEqual(2_000_000)
    expect(count('select count(*) as held from unused_blobs where hash like ?', '0%')).toBeGreaterThan(39_000)
  })
  test('whatever is past the transaction comes back at the sweep', async () => {
    const id = await held()
    const bucket = env.NOTES as unknown as { delete(keys: string | string[]): Promise<void> }
    const real = bucket.delete.bind(bucket)
    bucket.delete = () => Promise.reject(new Error('the bucket is not answering'))
    const purge = await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    expect(purge.status).toBe(200)
    expect(remaining(id)).toEqual(nothing)
    expect(env.keys()).toContain(`versions/${versionOf(id)}`)
    bucket.delete = real
    await sweepLeftovers(env)
    expect(env.keys()).not.toContain(`spaces/${space}/${id}`)
    expect(env.keys()).not.toContain(`crdt/${id}`)
    expect(env.keys()).not.toContain(`versions/${versionOf(id)}`)
  })
  test('nor does telling a machine what ended take the purge back', async () => {
    const id = await held()
    env.justBefore(/insert into machine_events/, () => {
      throw new Error('D1 is not answering')
    })
    const purge = await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    expect(purge.status).toBe(200)
    expect(remaining(id)).toEqual(nothing)
  })
  test('emptying the trash goes on past one that failed, and says so', async () => {
    const stuck = await held('Stuck.md')
    const fine = await held('Fine.md')
    const recovered = failing(/delete from form_answers/, stuck)
    const first = await call(env, '/v1/trash', { method: 'DELETE', token })
    expect(first.status).toBe(500)
    expect(remaining(fine)).toEqual(nothing)
    expect(env.db.prepare('select deleted_at from notes where id = ?').get(stuck)).not.toEqual({
      deleted_at: null,
    })
    recovered()
    expect((await call(env, '/v1/trash', { method: 'DELETE', token })).status).toBe(200)
    expect(remaining(stuck)).toEqual(nothing)
  })
  test('the nightly job goes on past one that failed, and the next night finishes it', async () => {
    const stuck = await held('Stuck.md')
    const fine = await held('Fine.md')
    env.db.prepare('update notes set deleted_at = 1 where id in (?, ?)').run(stuck, fine)
    const recovered = failing(/delete from form_answers/, stuck)
    await purgeExpired(env, Date.now())
    expect(remaining(fine)).toEqual(nothing)
    expect(env.db.prepare('select deleted_at from notes where id = ?').get(stuck)).toEqual({
      deleted_at: 1,
    })
    recovered()
    await purgeExpired(env, Date.now())
    expect(remaining(stuck)).toEqual(nothing)
  })
  test('a restore landing just ahead of it keeps the history too', async () => {
    const id = await held()
    const whole = remaining(id)
    env.justBefore(/select kind, hash, paper, front_rev, size/, () => {
      env.db.prepare('update notes set deleted = 0, deleted_at = null where id = ?').run(id)
    })
    const purge = await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    expect(purge.status).toBe(404)
    expect(remaining(id)).toEqual(whole)
    expect(await env.NOTES.get(`versions/${versionOf(id)}`)).not.toBe(null)
    expect(env.keys()).toContain(`spaces/${space}/${id}`)
  })
})
describe('a v1 note deleted again', () => {
  async function v1Note(): Promise<string> {
    return (
      await call(env, `/v1/spaces/${space}/notes`, {
        token,
        body: { path: 'Old.md', content: 'x' },
      })
    ).json.note.id
  }
  const row = (id: string) =>
    env.db.prepare('select deleted, deleted_at, version, name_key from notes where id = ?').get(id) as {
      deleted: number
      deleted_at: number | null
      version: number
      name_key: string | null
    }
  test('keeps the days it already had in Recently deleted', async () => {
    const id = await v1Note()
    expect(row(id).name_key).toBeNull()
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    env.db.prepare('update notes set deleted_at = 1 where id = ?').run(id)
    const before = row(id)
    expect((await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })).status).toBe(200)
    expect(row(id)).toEqual(before)
  })
  test('once purged, stays a tombstone and never comes back to Recently deleted', async () => {
    const id = await v1Note()
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    const before = row(id)
    expect(before.deleted_at).toBeNull()
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    expect(row(id)).toEqual(before)
    expect((await call(env, `/v1/trash/notes/${id}/restore`, { method: 'POST', token })).status).toBe(404)
  })
})
describe('an id made by another space', () => {
  test('is not made again in this one', async () => {
    const id = (
      await call(env, `/v1/spaces/${space}/notes`, {
        token,
        body: { path: 'Live.md', content: 'still here\n' },
      })
    ).json.note.id
    const made = await createUnder(await anotherAccount(), id)
    expect(made.status).toBe(200)
    expect(made.json.results[0]).toMatchObject({ refused: 'gone' })
  })
  test('is not made again as a folder, and the rest of the batch still applies', async () => {
    const mine = await anotherAccount()
    const folder = 'folder-of-mine'
    await call(env, `/v2/spaces/${mine.space}/ops`, {
      token: mine.token,
      body: { ops: [{ op: 'mine', t: 'mkdir', id: folder, parent: null, name: 'Mine', seen: 0 }] },
    })
    await call(env, `/v2/spaces/${space}/prepare`, { token, method: 'POST' })
    const made = await call<{ results: Record<string, unknown>[] }>(env, `/v2/spaces/${space}/ops`, {
      token,
      body: {
        ops: [
          { op: 'theirs', t: 'mkdir', id: folder, parent: null, name: 'Theirs', seen: 0 },
          { op: 'fine', t: 'mkdir', id: 'folder-fine', parent: null, name: 'Fine', seen: 0 },
        ],
      },
    })
    expect(made.status).toBe(200)
    expect(made.json.results[0]).toMatchObject({ refused: 'gone' })
    expect(made.json.results[1]).toMatchObject({ id: 'folder-fine' })
  })
  test('while a create this space already answered is answered the same again', async () => {
    const other = await anotherAccount()
    const first = await createUnder(other, 'mine-1', 'op-once')
    expect(first.json.results[0]).not.toHaveProperty('refused')
    const again = await createUnder(other, 'mine-1', 'op-once')
    expect(again.json.results[0]).toEqual(first.json.results[0])
  })
})
describe('what a purge stops paying for', () => {
  const used = async () => (await call<{ used: number }>(env, '/v1/usage', { token })).json.used
  async function upload(text: string, type: string): Promise<string> {
    const bytes = new TextEncoder().encode(text)
    const hash = createHash('sha256').update(bytes).digest('hex')
    const up = await call(env, `/v1/blobs/${hash}`, {
      method: 'PUT',
      token,
      raw: bytes,
      headers: { 'content-type': type },
    })
    expect(up.status).toBeLessThan(300)
    return hash
  }
  test('a file of a space purged for good', async () => {
    await call(env, `/v2/spaces/${space}/prepare`, { token, method: 'POST' })
    const before = await used()
    const bytes = new TextEncoder().encode('x'.repeat(5000))
    const hash = createHash('sha256').update(bytes).digest('hex')
    await call(env, `/v2/blobs/${hash}`, {
      method: 'PUT',
      token,
      raw: bytes,
      headers: { 'content-type': 'application/octet-stream' },
    })
    await call(env, `/v2/spaces/${space}/ops`, {
      token,
      body: {
        ops: [
          {
            op: 'f1',
            t: 'create',
            id: 'file_1',
            kind: 'file',
            parent: null,
            name: 'a.bin',
            hash,
            size: 5000,
            seen: 0,
          },
        ],
      },
    })
    await call(env, `/v2/spaces/${space}/ops`, {
      token,
      body: { ops: [{ op: 'd1', t: 'delete', id: 'file_1', seen: 999 }] },
    })
    await call(env, `/v1/spaces/${space}`, { method: 'DELETE', token })
    expect((await call(env, `/v1/trash/spaces/${space}`, { method: 'DELETE', token })).status).toBe(200)
    expect(await used()).toBe(before)
    expect(env.keys()).not.toContain(`blobs/${hash}`)
  })
  test('a picture of a note purged for good, and not one another note still shows', async () => {
    const gone = await upload('only in the purged note', 'image/png')
    const kept = await upload('in both notes', 'image/png')
    const id = (
      await call(env, `/v1/spaces/${space}/notes`, {
        token,
        body: {
          path: 'A.md',
          content: `![](https://orden.so/i/${gone}.png) ![](https://orden.so/i/${kept}.png)`,
        },
      })
    ).json.note.id
    await call(env, `/v1/spaces/${space}/notes`, {
      token,
      body: { path: 'B.md', content: `![](https://orden.so/i/${kept}.png)` },
    })
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    expect((await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })).status).toBe(200)
    expect(await stored(env, gone)).toBe(404)
    expect(await stored(env, kept)).toBe(200)
  })
  test('keeps a picture an unread note of its own might show, and asks again later', async () => {
    const hash = await upload('maybe somewhere else', 'image/png')
    const id = (
      await call(env, `/v1/spaces/${space}/notes`, {
        token,
        body: { path: 'A.md', content: `![](https://orden.so/i/${hash}.png)` },
      })
    ).json.note.id
    const old = (
      await call(env, `/v1/spaces/${space}/notes`, {
        token,
        body: { path: 'Old.md', content: 'x' },
      })
    ).json.note.id
    env.db.prepare('update notes set front_rev = 1 where id = ?').run(old)
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })
    expect(await stored(env, hash)).toBe(200)
    expect(env.db.prepare('select hash from unused_blobs').all()).toEqual([{ hash }])
    env.db.prepare('update notes set front_rev = ? where id = ?').run(FRONT_REV, old)
    expect(await sweepUnused(env, NIGHTLY, Date.now() + GRACE)).toBe(1)
    expect(await stored(env, hash)).toBe(404)
  })
  test('a notebook’s paper', async () => {
    const before = await used()
    const id = (
      await call(env, `/v1/spaces/${space}/notes`, {
        token,
        body: { path: 'L.pages', content: '{}' },
      })
    ).json.note.id
    const hash = await upload('%PDF-1.4\npurged\n%%EOF\n', 'application/pdf')
    await call(env, `/v1/notes/${id}/paper`, { method: 'PUT', token, body: { hash } })
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    expect((await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })).status).toBe(200)
    expect(await used()).toBe(before)
  })
  test('reads the unread notes once for everything a sweep asks about', async () => {
    const other = await signIn(env, 'other@example.com')
    const theirs = (await call(env, '/v1/spaces', { token: other, body: { name: 'Big' } })).json.space.id
    await joined(env, other, theirs, 'owner@example.com', 'write', { as: token })
    for (let at = 0; at < 260; at++) {
      env.db
        .prepare(
          `insert into notes (id, space_id, path, seq, updated_at, size, hash, front_rev)
           values (?, ?, ?, ?, 1, 5, 'h', 1)`,
        )
        .run(`old${String(at)}`, theirs, `old${String(at)}.md`, 1000 + at)
    }
    const lines: string[] = []
    for (let at = 0; at < 25; at++) {
      const hash = await upload(`picture ${String(at)}`, 'image/png')
      lines.push(`![](https://orden.so/i/${hash}.png)`)
    }
    const id = (
      await call(env, `/v1/spaces/${space}/notes`, {
        token,
        body: { path: 'P.md', content: lines.join('\n') },
      })
    ).json.note.id
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    const bucket = env.NOTES as unknown as { get: (...asked: unknown[]) => unknown }
    const real = bucket.get.bind(bucket)
    let gets = 0
    bucket.get = (...asked: unknown[]) => {
      if (String(asked[0]).startsWith('spaces/')) gets += 1
      return real(...asked)
    }
    expect((await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })).status).toBe(200)
    expect(gets).toBeLessThanOrEqual(251)
  })
})
describe('a picture nothing shows any more', () => {
  const DAY = 24 * 60 * 60 * 1000
  async function picture(text: string): Promise<string> {
    const bytes = new TextEncoder().encode(text)
    const hash = createHash('sha256').update(bytes).digest('hex')
    await call(env, `/v1/blobs/${hash}`, {
      method: 'PUT',
      token,
      raw: bytes,
      headers: { 'content-type': 'image/png' },
    })
    return hash
  }
  const holds = (hash: string) =>
    (env.db.prepare('select count(*) as n from blobs where hash = ?').get(hash) as { n: number }).n
  const listed = () => (env.db.prepare('select count(*) as n from unused_blobs').get() as { n: number }).n
  const shows = async (path: string, hash: string): Promise<string> =>
    (
      await call(env, `/v1/spaces/${space}/notes`, {
        token,
        body: { path, content: `![](https://orden.so/i/${hash}.png)\n` },
      })
    ).json.note.id
  async function purgedAtNight(id: string): Promise<void> {
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    env.db.prepare('update notes set deleted_at = 1 where id = ?').run(id)
    await purgeExpired(env, Date.now())
  }
  const daysAgo = (many: number) => env.db.prepare('update unused_blobs set since = since - ?').run(many * DAY)
  test('stays the night its last note goes, and goes once the grace has passed', async () => {
    const hash = await picture('one')
    await purgedAtNight(await shows('A.md', hash))
    expect(holds(hash)).toBe(1)
    expect(await stored(env, hash)).toBe(200)
    await purgeExpired(env, Date.now() + GRACE - DAY)
    expect(holds(hash)).toBe(1)
    await purgeExpired(env, Date.now() + GRACE)
    expect(holds(hash)).toBe(0)
    expect(listed()).toBe(0)
    expect(await stored(env, hash)).toBe(404)
  })
  test('stays when a note shows it again inside the grace', async () => {
    const hash = await picture('two')
    await purgedAtNight(await shows('A.md', hash))
    daysAgo(20)
    await shows('B.md', hash)
    await purgeExpired(env, Date.now() + 15 * DAY)
    expect(holds(hash)).toBe(1)
    expect(listed()).toBe(0)
  })
  test('waits the grace from the last time a note let go of it', async () => {
    const hash = await picture('three')
    await purgedAtNight(await shows('A.md', hash))
    daysAgo(20)
    await purgedAtNight(await shows('B.md', hash))
    await purgeExpired(env, Date.now() + 15 * DAY)
    expect(holds(hash)).toBe(1)
    await purgeExpired(env, Date.now() + GRACE)
    expect(holds(hash)).toBe(0)
  })
  test('a delete forever lets go at once of what it deleted, and not of what waits out its grace', async () => {
    const waiting = await picture('waiting')
    await purgedAtNight(await shows('A.md', waiting))
    daysAgo(1)
    const deleted = await picture('deleted')
    const id = await shows('B.md', deleted)
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    expect((await call(env, `/v1/trash/notes/${id}`, { method: 'DELETE', token })).status).toBe(200)
    expect(holds(deleted)).toBe(0)
    expect(holds(waiting)).toBe(1)
    expect(listed()).toBe(1)
  })
  async function rewritten(id: string, content: string): Promise<void> {
    const note = env.db.prepare('select * from notes where id = ?').get(id) as Note
    expect(await saveNote(env, note, content, note.path)).not.toBeNull()
  }
  const versionsGone = () => sweepVersions(env, Date.now() + 2 * GRACE)
  const owner = () =>
    (env.db.prepare('select user_id from spaces where id = ?').get(space) as { user_id: string }).user_id
  const phoneSeen = (at: number) =>
    env.db
      .prepare(
        `insert into devices (id, user_id, name, platform, created_at, last_seen_at)
         values ('phone', ?1, 'Phone', 'ios', ?2, ?2)
         on conflict(id) do update set last_seen_at = excluded.last_seen_at`,
      )
      .run(owner(), at)
  test('goes once the grace has passed after a note that stays stops showing it', async () => {
    const hash = await picture('dropped')
    const id = await shows('A.md', hash)
    await rewritten(id, 'no picture now\n')
    await versionsGone()
    expect(listed()).toBe(1)
    await purgeExpired(env, Date.now() + GRACE - DAY)
    expect(holds(hash)).toBe(1)
    await purgeExpired(env, Date.now() + GRACE)
    expect(holds(hash)).toBe(0)
    expect(listed()).toBe(0)
  })
  test('stays when another note still shows it', async () => {
    const hash = await picture('twice')
    const id = await shows('A.md', hash)
    await shows('B.md', hash)
    await rewritten(id, 'gone here\n')
    await versionsGone()
    await purgeExpired(env, Date.now() + GRACE)
    expect(holds(hash)).toBe(1)
    expect(listed()).toBe(0)
  })
  test('stays when the note shows it again inside the grace', async () => {
    const hash = await picture('back')
    const id = await shows('A.md', hash)
    await rewritten(id, 'gone for now\n')
    await versionsGone()
    daysAgo(20)
    await rewritten(id, `back again ![](https://orden.so/i/${hash}.png)\n`)
    await purgeExpired(env, Date.now() + GRACE)
    expect(holds(hash)).toBe(1)
    expect(listed()).toBe(0)
  })
  test('stays while a saved version shows it, and goes a grace after that version goes', async () => {
    const hash = await picture('versioned')
    const id = await shows('A.md', hash)
    await rewritten(id, 'gone from the note\n')
    await purgeExpired(env, Date.now() + GRACE)
    expect(holds(hash)).toBe(1)
    expect(listed()).toBe(1)
    await versionsGone()
    await purgeExpired(env, Date.now() + 2 * GRACE - DAY)
    expect(holds(hash)).toBe(1)
    await purgeExpired(env, Date.now() + 2 * GRACE)
    expect(holds(hash)).toBe(0)
    expect(listed()).toBe(0)
  })
  test('waits for a device not seen since it was let go of', async () => {
    phoneSeen(Date.now() - DAY)
    const hash = await picture('offline')
    const id = await shows('A.md', hash)
    await rewritten(id, 'gone while the phone sleeps\n')
    await versionsGone()
    await purgeExpired(env, Date.now() + GRACE)
    expect(holds(hash)).toBe(1)
    expect(listed()).toBe(1)
    phoneSeen(Date.now() + DAY)
    await purgeExpired(env, Date.now() + GRACE + DAY)
    expect(holds(hash)).toBe(0)
  })
  test('stops waiting for a device away longer than devices count', async () => {
    phoneSeen(Date.now() - DAY)
    const hash = await picture('lost phone')
    const id = await shows('A.md', hash)
    await rewritten(id, 'gone, phone in a drawer\n')
    await versionsGone()
    await purgeExpired(env, Date.now() + DEVICES_COUNT_FOR)
    expect(holds(hash)).toBe(0)
  })
})
