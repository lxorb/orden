import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Canvas, type CanvasNode, readCanvas, writeCanvas } from '@orden/markdown/canvas'
import {
  hash32,
  type OpsResponse,
  type PullResponse,
  type PushResponse,
  roomNews,
  seedPlane,
  seedUpdate,
} from '@orden/sync-core'
import { receive, syncStep1, syncStep2Of, syncUpdate, TEXT } from '@orden/rooms'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { sweepLeftovers } from '../src/sync-server-engine/src/api'
import { NoteRoom } from '../src/sync-server-engine/src/rooms/room'
import { asBeforeTheTree, call, revOf, signIn, type TestEnv, testEnv, rpc, toolSays } from './harness'
import { hubs } from './hub-fakes'
import { FakeSocket, join, say } from './room'
import { framed, type Live, live } from './sync2'

let env: TestEnv
let rooms: Live
let token: string
let space: string
beforeEach(async () => {
  env = testEnv()
  rooms = live(env)
  token = await signIn(env, 'rooms@example.com')
  space = (await call(env, '/v1/spaces', { token, body: { name: 'Rooms' } })).json.space.id
  asBeforeTheTree(env)
})
afterEach(() => vi.useRealTimers())
async function made(path: string, content: string): Promise<string> {
  const answer = await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content } })
  return answer.json.note.id
}
async function prepare() {
  await call(env, `/v2/spaces/${space}/prepare`, { token, method: 'POST' })
}
function row(id: string): { version: number; hash: string; path: string; deleted: number } {
  return env.db.prepare('select * from notes where id = ?').get(id) as never
}
function updatedBy(id: string): string {
  return (env.db.prepare('select updated_by from notes where id = ?').get(id) as { updated_by: string }).updated_by
}
async function body(id: string): Promise<string> {
  const object = await env.NOTES.get(`spaces/${space}/${id}`)
  return object ? await object.text() : ''
}
class Device {
  readonly doc = new Y.Doc()
  seq: number
  private pushes = 0
  constructor(
    readonly id: string,
    text: string,
    readonly name: string,
  ) {
    Y.applyUpdateV2(this.doc, seedUpdate(id, 1, text))
    this.seq = text ? 1 : 0
  }
  get words(): string {
    return this.doc.getText(TEXT).toJSON()
  }
  type(at: number, words: string): { base: Uint8Array; update: Uint8Array } {
    const base = Y.encodeStateVector(this.doc)
    this.doc.getText(TEXT).insert(at, words)
    return { base, update: Y.encodeStateAsUpdateV2(this.doc, base) }
  }
  push(pending: { base: Uint8Array; update: Uint8Array }, push = `${this.name}-${String(++this.pushes)}`) {
    return framed<PushResponse>(env, '/v2/docs/push', token, {
      docs: [{ id: this.id, push, epoch: 1, seq: this.seq, ...pending, at: 1 }],
    })
  }
}
describe('a room holding a note on sync v2', () => {
  test('seeds its epoch byte for byte as a device seeds it', async () => {
    const text = '# Plan\n\nWe ship on Monday.\n'
    const id = await made('Plan.md', text)
    await prepare()
    await join(rooms.of(id).room, { id, spaceId: space })
    await rooms.settle()
    expect(await snapshotOf(id)).toEqual(seedUpdate(id, 1, text))
  })
  test('takes a push made on its version, written down before it answers', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const device = new Device(id, 'one\n', 'laptop')
    const { value } = await device.push(device.type(4, 'two\n'))
    const answer = value.docs[0]
    expect(answer).toMatchObject({ id, ok: true, seq: 2 })
    const { state } = rooms.of(id)
    expect(state.kept.get('version')).toMatchObject({ seq: 2 })
    expect(await body(id)).toBe('one\n')
    await rooms.settle()
    expect(await body(id)).toBe('one\ntwo\n')
    expect(row(id).version).toBeGreaterThan(1)
  })
  test('answers moved, with what the device is missing, once it has moved past the version', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const laptop = new Device(id, 'one\n', 'laptop')
    const phone = new Device(id, 'one\n', 'phone')
    expect(await laptop.push(laptop.type(0, 'laptop ')).then((one) => one.value.docs[0])).toMatchObject({ ok: true })
    const { value } = await phone.push(phone.type(4, 'phone\n'))
    const moved = value.docs[0]
    if (!moved || !('moved' in moved)) throw new Error(`not moved: ${JSON.stringify(moved)}`)
    expect(moved.seq).toBe(2)
    const remote = new Y.Doc()
    Y.applyUpdateV2(remote, seedUpdate(id, 1, 'one\n'))
    Y.applyUpdateV2(remote, moved.moved)
    expect(remote.getText(TEXT).toJSON()).toBe('laptop one\n')
  })
  test('answers a push sent again with the answer it gave the first time', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const device = new Device(id, 'one\n', 'laptop')
    const pending = device.type(0, 'x')
    const first = await device.push(pending, 'same')
    const again = await device.push(pending, 'same')
    expect(again.value.docs).toEqual(first.value.docs)
    await rooms.settle()
    expect(await body(id)).toBe('xone\n')
  })
  test('acknowledges at its settle to v2 sockets, and says nothing new to v1 ones', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const v2 = await join(rooms.of(id).room, { id, spaceId: space })
    const v1 = await join(rooms.of(id).room, { id, spaceId: space })
    v2.serializeAttachment({ ...(v2.deserializeAttachment() as object), v2: true })
    v2.take()
    v1.take()
    const device = new Device(id, 'one\n', 'laptop')
    await device.push(device.type(0, 'x'))
    await rooms.settle()
    const acks = v2
      .take()
      .map((one) => roomNews(one))
      .filter((one) => one?.t === 'ack')
    expect(acks.at(-1)).toMatchObject({ t: 'ack', seq: 2 })
    expect(v1.take().some((one) => roomNews(one) !== null)).toBe(false)
  })
  test('acknowledges what a v2 socket joins with once all of it is stored, though nobody writes any more', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const device = new Device(id, 'one\n', 'laptop')
    const update = Y.encodeStateAsUpdate(device.doc)
    const joining = async (v2: boolean) => {
      const { room, state } = rooms.of(id)
      const socket = await join(room, { id, spaceId: space })
      socket.serializeAttachment({ ...(socket.deserializeAttachment() as object), v2 })
      await say(room, state, socket, syncStep2Of(update))
      return socket.take().flatMap((one) => roomNews(one)?.t ?? [])
    }
    await device.push(device.type(0, 'x'))
    expect(await joining(true)).toEqual([])
    await rooms.settle()
    expect(await joining(true)).toEqual(['ack'])
    expect(await joining(false)).toEqual([])
  })
  test('brings a deleted note back when words land on it, and tells the device that wrote them too', async () => {
    const running = hubs(env)
    env.HUB = running.HUB
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const phone = await signIn(env, 'rooms@example.com')
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token: phone })
    expect(row(id).deleted).toBe(1)
    const device = new Device(id, 'one\n', 'laptop')
    await device.push(device.type(4, 'kept\n'))
    running.asked.length = 0
    await rooms.settle()
    expect(row(id).deleted).toBe(0)
    expect(await body(id)).toBe('one\nkept\n')
    const pokes = running.asked.filter((one) => one.ask === 'changed')
    expect(pokes.map((one) => one.headers.get('x-orden-from'))).toEqual(['', expect.stringMatching(/^session:/)])
  })
  test('comes back only for words another device wrote after the delete, in every order of words, delete and settle, and keeps every word (lxorb/orden-issues#2519)', async () => {
    const phone = await signIn(env, 'rooms@example.com')
    await made('First.md', 'one\n')
    await prepare()
    vi.useFakeTimers({ toFake: ['Date'] })
    const seen: object[] = []
    const wanted: object[] = []
    for (const deleter of [phone, token])
      for (const deletedAfter of [0, 1, 2])
        for (const settles of [0, 1, 2, 3]) {
          const id = await made(`${String(seen.length)}.md`, 'one\n')
          const device = new Device(id, 'one\n', id)
          const steps = ['two\n', 'three\n'].map((words) => async () => {
            const { value } = await device.push(device.type(device.words.length, words))
            device.seq = (value.docs[0] as { seq: number }).seq
          })
          steps.splice(deletedAfter, 0, async () => {
            await call(env, `/v1/notes/${id}`, { method: 'DELETE', token: deleter })
          })
          let by = ''
          for (const [at, step] of steps.entries()) {
            vi.setSystemTime(Date.now() + 1_000)
            await step()
            if (at === deletedAfter) by = updatedBy(id)
            if (settles & (1 << at)) await rooms.settle()
          }
          await rooms.settle()
          const order = { own: deleter === token, deletedAfter, settles }
          const stays = deleter === token || deletedAfter === 2
          seen.push({
            ...order,
            deleted: row(id).deleted,
            words: await body(id),
            deleterKept: !stays || by === updatedBy(id),
          })
          wanted.push({ ...order, deleted: stays ? 1 : 0, words: 'one\ntwo\nthree\n', deleterKept: true })
        }
    expect(seen).toEqual(wanted)
  })
  test('goes for good when it is moved away while the words of the mover are on their way, in every order of words, delete and settle, whoever made it (lxorb/orden-issues#2499)', async () => {
    const phone = await signIn(env, 'rooms@example.com')
    await prepare()
    const seen: object[] = []
    const wanted: object[] = []
    for (const maker of [phone, token])
      for (const deletedAfter of [0, 1, 2])
        for (const settles of [0, 1, 2, 3, 4, 5, 6, 7]) {
          const path = `${String(seen.length)}.md`
          const { note } = (
            await call(env, `/v1/spaces/${space}/notes`, { token: maker, body: { path, content: 'one\n' } })
          ).json
          const device = new Device(note.id, 'one\n', note.id)
          const steps = ['two\n', 'three\n'].map((words) => async () => {
            const { value } = await device.push(device.type(device.words.length, words))
            device.seq = (value.docs[0] as { seq: number }).seq
          })
          steps.splice(deletedAfter, 0, async () => {
            const op = { op: `delete-${note.id}`, t: 'delete', id: note.id, seen: note.seq }
            const { value } = await framed<OpsResponse>(env, `/v2/spaces/${space}/ops`, token, { ops: [op] })
            expect(value.results).toEqual([{ op: op.op, ok: true }])
          })
          for (const [at, step] of steps.entries()) {
            await step()
            if (settles & (1 << at)) await rooms.settle()
          }
          await rooms.settle()
          const order = { own: maker === token, deletedAfter, settles }
          seen.push({ ...order, deleted: row(note.id).deleted, words: await body(note.id) })
          wanted.push({ ...order, deleted: 1, words: 'one\ntwo\nthree\n' })
        }
    expect(seen).toEqual(wanted)
  })
  test('leaves a note deleted when the words are the deleting device’s own, and keeps them in it (#413)', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const device = new Device(id, 'one\n', 'laptop')
    const typed = device.type(4, 'kept\n')
    await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    const deletedAt = (env.db.prepare('select deleted_at from notes where id = ?').get(id) as { deleted_at: number })
      .deleted_at
    await device.push(typed)
    await rooms.settle()
    expect(row(id).deleted).toBe(1)
    expect(env.db.prepare('select deleted_at from notes where id = ?').get(id)).toEqual({ deleted_at: deletedAt })
    expect(await body(id)).toBe('one\nkept\n')
    expect((await call(env, `/v1/notes/${id}`, { token })).json.content).toBe('one\nkept\n')
    const trashed = await call<{ notes: { id: string }[] }>(env, '/v1/trash', { token })
    expect(trashed.json.notes.map((one) => one.id)).toEqual([id])
    expect((await call(env, `/v1/trash/notes/${id}/restore`, { method: 'POST', token })).status).toBe(200)
    expect(row(id).deleted).toBe(0)
    expect((await call(env, `/v1/notes/${id}`, { token })).json.content).toBe('one\nkept\n')
  })
})
describe('a room between its document and the row that names it', () => {
  async function typedThen(work: (id: string) => Promise<unknown>, deleted = false) {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const device = new Device(id, 'one\n', 'laptop')
    await device.push(device.type(4, 'two\n'))
    if (deleted) await call(env, `/v1/notes/${id}`, { method: 'DELETE', token })
    const put = env.NOTES.put.bind(env.NOTES)
    env.NOTES.put = (async (...sent: Parameters<typeof put>) => {
      const kept = await put(...sent)
      if (!sent[0].startsWith('crdt/')) return kept
      env.NOTES.put = put
      await work(id)
      return kept
    }) as typeof put
    return { id, device }
  }
  const says = async (id: string) => (await call(env, `/v1/notes/${id}`, { token })).json.content
  const documentSays = async (id: string) => {
    const doc = new Y.Doc()
    Y.applyUpdateV2(doc, await snapshotOf(id))
    return doc.getText(TEXT).toJSON()
  }
  const counted = (id: string) =>
    (env.db.prepare('select count(*) as n from note_versions where note_id = ?').get(id) as { n: number }).n
  test.each(['alarm', 'next words'])('that dies there brings the row after it at its %s, once', async (wakes) => {
    const { id, device } = await typedThen(() => Promise.reject(new Error('the room died')))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { room, state } = rooms.of(id)
    const { version } = row(id)
    const versions = counted(id)
    state.takeAlarm()
    await room.alarm()
    await state.idle()
    const mcp = await call(env, '/v1/mcp/token', { token, body: { readOnly: false } })
    expect(await toolSays(env, mcp.json.token, 'read_note', { space: 'Rooms', path: 'Plan.md' })).not.toContain('two')
    expect([await says(id), row(id).version]).toEqual(['one\n', version])
    const all = rooms.all() as Map<string, { room: NoteRoom; state: typeof state }>
    all.set(id, { state, room: new NoteRoom(state as unknown as DurableObjectState, env) })
    if (wakes === 'next words') {
      state.takeAlarm()
      device.seq = 2
      await device.push(device.type(8, 'three\n'))
    }
    await rooms.settle()
    expect(await says(id)).toBe(wakes === 'alarm' ? 'one\ntwo\n' : 'one\ntwo\nthree\n')
    expect([row(id).version, counted(id)]).toEqual([version + 1, versions + 1])
    expect(await documentSays(id)).toBe(await says(id))
  })
  test('that is asked to save again meanwhile does it after, and the document is never the older one', async () => {
    const asked: Promise<unknown>[] = []
    const { id, device } = await typedThen(() => Promise.resolve())
    const other = new Device(await made('Other.md', 'one\n'), 'one\n', 'laptop')
    const closes = (one: string) => rooms.of(one).room.webSocketClose(new FakeSocket() as unknown as WebSocket)
    const put = env.NOTES.put.bind(env.NOTES)
    env.NOTES.put = (async (...sent: Parameters<typeof put>) => {
      if (sent[0] !== `crdt/${id}`) return await put(...sent)
      env.NOTES.put = put
      device.seq = 2
      await device.push(device.type(8, 'three\n'))
      asked.push(closes(id))
      await other.push(other.type(4, 'two\n'))
      await closes(other.id)
      expect(await says(other.id)).toBe('one\ntwo\n')
      return await put(...sent)
    }) as typeof put
    await rooms.settle()
    await Promise.all(asked)
    await rooms.settle()
    expect(asked).toHaveLength(1)
    expect([await says(id), await documentSays(id)]).toEqual(Array(2).fill('one\ntwo\nthree\n'))
  })
  test('that finds the note deleted keeps the words in it, and it comes back with them', async () => {
    const phone = await signIn(env, 'rooms@example.com')
    const { id } = await typedThen((one) => call(env, `/v1/notes/${one}`, { method: 'DELETE', token: phone }))
    await rooms.settle()
    if (row(id).deleted) await call(env, `/v1/trash/notes/${id}/restore`, { method: 'POST', token })
    expect([row(id).deleted, await says(id)]).toEqual([0, 'one\ntwo\n'])
  })
  test('that finds the note purged writes nothing into it, and its document goes with the rest', async () => {
    let purging: Promise<unknown> | undefined
    const other = await made('Other.md', 'one\n')
    await call(env, `/v1/notes/${other}`, { method: 'DELETE', token })
    const purge = (one: string) => call(env, `/v1/trash/notes/${one}`, { method: 'DELETE', token })
    const { id } = await typedThen(async (one) => {
      purging = purge(one)
      await purge(other)
      await env.NOTES.put(`crdt/${one}`, 'kept while it was purged')
    }, true)
    await rooms.settle()
    await purging
    expect(row(id)).toMatchObject({ deleted: 1, hash: '' })
    await sweepLeftovers(env)
    const left = await Promise.all([`crdt/${id}`, `spaces/${space}/${id}`].map((key) => env.NOTES.head(key)))
    expect(left).toEqual([null, null])
  })
  test('that finds another epoch carries the words into it, once', async () => {
    const { id } = await typedThen((one) => {
      env.db.prepare('update notes set epoch = 2, epoch_base = hash where id = ?').run(one)
      return Promise.resolve()
    })
    await rooms.settle()
    expect(row(id)).toMatchObject({ epoch: 2 })
    expect(await says(id)).toBe('one\ntwo\n')
    expect(env.db.prepare('select count(*) as n from notes where space_id = ?').get(space)).toEqual({ n: 1 })
  })
  test('that has no space for the words keeps no document of them either', async () => {
    const { id } = await typedThen(() => Promise.reject(new Error('a document was kept')))
    env.db.prepare('update users set storage_limit = 1').run()
    await rooms.settle()
    expect([await says(id), await env.NOTES.head(`crdt/${id}`)]).toEqual(['one\n', null])
  })
})
describe('whole texts', () => {
  test('a v1 save on the version it read lands as operations a v2 device pulls', async () => {
    const id = await made('Plan.md', 'one\ntwo\n')
    await prepare()
    const put = await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token,
      body: { content: 'one\n2\n', baseVersion: row(id).version },
    })
    expect(put.status, put.text).toBe(200)
    expect(put.json.note.hash).toBe(row(id).hash)
    const device = new Device(id, 'one\ntwo\n', 'phone')
    const { value } = await framed<PullResponse>(env, '/v2/docs/pull', token, {
      docs: [{ id, epoch: 1, sv: Y.encodeStateVector(device.doc) }],
    })
    const pulled = value.docs[0]
    if (!pulled || !('update' in pulled)) throw new Error('nothing pulled')
    Y.applyUpdateV2(device.doc, pulled.update)
    expect(device.words).toBe('one\n2\n')
    const clients = [...Y.decodeStateVector(Y.encodeStateVectorFromUpdateV2(pulled.update)).keys()]
    expect(clients).toEqual([hash32(id, 'account')])
  })
  test('a v1 save naming an older version is the 409 it always was', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const stale = row(id).version
    await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token,
      body: { content: 'two\n', baseVersion: stale },
    })
    const late = await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token,
      body: { content: 'three\n', baseVersion: stale },
    })
    expect(late.status).toBe(409)
    expect(await body(id)).toBe('two\n')
  })
  test('the connector writes through the room too', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const device = new Device(id, 'one\n', 'laptop')
    await device.push(device.type(4, 'typed\n'))
    await rooms.settle()
    const mcp = await call(env, '/v1/mcp/token', { token, body: { readOnly: false } })
    const written = await rpc(env, mcp.json.token, 'tools/call', {
      name: 'write_note',
      arguments: {
        space: 'Rooms',
        path: 'Plan.md',
        content: 'one\ntyped\nconnector\n',
        if_rev: revOf('one\ntyped\n'),
      },
    })
    expect(written.status).toBe(200)
    expect(written.json.result.content[0]?.text).toBe('Saved Plan.md.')
    expect(await body(id)).toBe('one\ntyped\nconnector\n')
  })
})
describe('the connector in a space whose tree is rows', () => {
  test('answers another spelling of a note that is there in words, and makes nothing', async () => {
    await made('Plan.md', 'one')
    await prepare()
    const mcp = await call(env, '/v1/mcp/token', { token, body: { readOnly: false } })
    const written = await rpc(env, mcp.json.token, 'tools/call', {
      name: 'write_note',
      arguments: { space: 'Rooms', path: 'plan.md', content: 'two' },
    })
    expect(written.json.result.content[0]?.text).toMatch(/another spelling/)
    expect(env.db.prepare('select count(*) as n from notes where space_id = ?').get(space)).toEqual({
      n: 1,
    })
  })
})
describe('an epoch starting', () => {
  test('a v1 room with words it never settled takes them into the new document', async () => {
    const id = await made('Plan.md', 'one\n')
    const { room, state } = rooms.of(id)
    const socket = await join(room, { id, spaceId: space })
    const device = new Y.Doc()
    const awareness = new Awareness(device)
    await say(room, state, socket, syncStep1(device))
    for (const message of socket.take()) receive(message, device, awareness, 'room')
    expect(device.getText(TEXT).toJSON()).toBe('one\n')
    const before = Y.encodeStateVector(device)
    device.getText(TEXT).insert(4, 'unsettled\n')
    await say(room, state, socket, syncUpdate(Y.encodeStateAsUpdate(device, before)))
    state.takeAlarm()
    await prepare()
    await room.alarm()
    await state.idle()
    await rooms.settle()
    expect(socket.closedWith?.code).toBe(1012)
    expect(await body(id)).toBe('one\nunsettled\n')
    const merged = new Y.Doc()
    Y.applyUpdateV2(merged, seedUpdate(id, 1, 'one\n'))
    Y.applyUpdateV2(merged, await snapshotOf(id))
    expect(merged.getText(TEXT).toJSON()).toBe('one\nunsettled\n')
  })
  async function startedOver(saved: string) {
    const id = await made('Plan.md', 'one\n')
    const { room, state } = rooms.of(id)
    const socket = await join(room, { id, spaceId: space })
    const device = new Y.Doc()
    const awareness = new Awareness(device)
    await say(room, state, socket, syncStep1(device))
    for (const message of socket.take()) receive(message, device, awareness, 'room')
    const before = Y.encodeStateVector(device)
    device.getText(TEXT).insert(4, 'unsettled\n')
    await say(room, state, socket, syncUpdate(Y.encodeStateAsUpdate(device, before)))
    state.takeAlarm()
    const put = await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token,
      body: { content: saved, baseVersion: row(id).version },
    })
    expect(put.status, put.text).toBe(200)
    await prepare()
    const { HUB, asked } = hubs(env)
    env.HUB = HUB
    await room.alarm()
    await state.idle()
    await rooms.settle()
    expect(socket.closedWith?.code).toBe(1012)
    const paths = env.db
      .prepare('select path, seq from notes where space_id = ? and deleted = 0 order by path')
      .all(space) as { path: string; seq: number }[]
    const told = asked.flatMap(({ ask, headers }) =>
      ask === 'changed' && headers.get('x-orden-from') === '' ? [Number(headers.get('x-orden-seq'))] : [],
    )
    return { words: await body(id), paths: paths.map((one) => one.path), copy: paths[0]?.seq, told }
  }
  test('keeps no copy of words the note already holds, which is Orden’s own echo', async () => {
    const after = await startedOver('one\nunsettled\nand more from the same hand\n')
    expect(after.paths).toEqual(['Plan.md'])
    expect(after.words).toBe('one\nunsettled\nand more from the same hand\n')
  })
  test('keeps no copy where the room holds every word the note does', async () => {
    const after = await startedOver('one\nunset')
    expect(after.paths).toEqual(['Plan.md'])
    expect(after.words).toBe('one\nunsettled\n')
  })
  test('keeps the room’s words beside the note where the two really parted, and tells everybody of the copy', async () => {
    const after = await startedOver('two\n')
    expect(after.paths).toHaveLength(2)
    expect(after.words).toBe('two\n')
    expect(after.told).toContain(after.copy)
  })
  test.each([
    ['goes on with the history R2 holds', true, 1],
    ['starts a new document where no history is left', false, 2],
  ])('a room whose storage is gone %s, and never opens on what it could not read', async (_what, isKept, epoch) => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const device = new Device(id, 'one\n', 'a')
    await device.push(device.type(4, 'two\n'))
    await rooms.settle()
    const { state } = rooms.of(id)
    const all = rooms.all() as Map<string, { room: NoteRoom; state: typeof state }>
    const lose = () => {
      state.kept.clear()
      all.set(id, { state, room: new NoteRoom(state as unknown as DurableObjectState, env) })
    }
    lose()
    const get = env.NOTES.get.bind(env.NOTES)
    env.NOTES.get = (key: string) => (key.startsWith('crdt/') ? Promise.reject(new Error('R2 is away')) : get(key))
    const typed = device.type(0, 'zero\n')
    const away = await device.push(typed)
    expect(away.value.docs[0]).toMatchObject({ refused: 'gone' })
    env.NOTES.get = () => Promise.resolve(null)
    lose()
    expect((await device.push(typed)).value.docs[0]).toMatchObject({ refused: 'gone' })
    env.NOTES.get = get
    if (!isKept) await env.NOTES.delete(`crdt/${id}`)
    lose()
    const { value } = await framed<PullResponse>(env, '/v2/docs/pull', token, {
      docs: [{ id, epoch: 1, sv: typed.base }],
    })
    expect(value.docs[0]).toMatchObject(isKept ? { update: expect.any(Uint8Array) as Uint8Array } : { epoch: 2 })
    device.seq = 3
    expect((await device.push(typed)).value.docs[0]).toMatchObject(isKept ? { ok: true } : { epoch: 2 })
    await rooms.settle()
    expect(await body(id)).toBe(isKept ? 'zero\none\ntwo\n' : 'one\ntwo\n')
    expect(row(id)).toMatchObject({ epoch })
  })
  test('never says ok to words whose place in the text the room does not have', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const device = new Device(id, 'one\n', 'a')
    const send = async (words: string) => {
      const [answer] = (await device.push(device.type(device.words.length, words))).value.docs
      if (answer && 'seq' in answer) device.seq = answer.seq
      return answer
    }
    await send('two\n')
    await rooms.settle()
    expect(await send('three\n')).toMatchObject({ ok: true })
    const { state } = rooms.of(id)
    state.kept.clear()
    const room = new NoteRoom(state as unknown as DurableObjectState, env)
    ;(rooms.all() as Map<string, unknown>).set(id, { state, room })
    expect(await send('four\n')).toEqual({ id, refused: 'gone' })
    const socket = await join(room, { id, spaceId: space })
    const lacks = Y.encodeStateVectorFromUpdateV2(seedUpdate(id, 1, 'one\n'))
    const whole = Y.convertUpdateFormatV2ToV1(Y.encodeStateAsUpdateV2(device.doc, lacks))
    await say(room, state, socket, syncUpdate(whole))
    await rooms.settle()
    expect(await body(id)).toBe('one\ntwo\nthree\nfour\n')
  })
  test('closes a v2 socket with the new epoch and 4001', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const { room, state } = rooms.of(id)
    const socket = await join(room, { id, spaceId: space })
    socket.serializeAttachment({ ...(socket.deserializeAttachment() as object), v2: true })
    socket.take()
    env.db.prepare('update notes set epoch = 2, epoch_base = hash where id = ?').run(id)
    await room.alarm()
    await state.idle()
    const news = socket.take().map((one) => roomNews(one))
    expect(news).toContainEqual({ t: 'epoch', epoch: 2, epochBase: row(id).hash })
    expect(socket.closedWith?.code).toBe(4001)
  })
})
describe('a note written with Windows line endings on sync v2', () => {
  const crlf = '# Lines\r\none\r\ntwo\r\n'
  const lf = '# Lines\none\ntwo\n'
  test('seeds its document without a carriage return, byte for byte as a device seeds it', async () => {
    const id = await made('Lines.md', crlf)
    await prepare()
    await join(rooms.of(id).room, { id, spaceId: space })
    await rooms.settle()
    expect(await snapshotOf(id)).toEqual(seedUpdate(id, 1, crlf))
    expect(await body(id)).toBe(crlf)
  })
  test('writes a pushed change back with the line endings the file had', async () => {
    const id = await made('Lines.md', crlf)
    await prepare()
    const device = new Device(id, crlf, 'laptop')
    expect(device.words).toBe(lf)
    await device.push(device.type(lf.length, 'three\n'))
    await rooms.settle()
    expect(await body(id)).toBe('# Lines\r\none\r\ntwo\r\nthree\r\n')
  })
  test('takes a v1 save in Windows line endings as the words a device counts', async () => {
    const id = await made('Lines.md', crlf)
    await prepare()
    const put = await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token,
      body: { content: '# Lines\r\none\r\n2\r\n', baseVersion: row(id).version },
    })
    expect(put.status, put.text).toBe(200)
    expect(await body(id)).toBe('# Lines\r\none\r\n2\r\n')
    const device = new Device(id, crlf, 'phone')
    const { value } = await framed<PullResponse>(env, '/v2/docs/pull', token, {
      docs: [{ id, epoch: 1, sv: Y.encodeStateVector(device.doc) }],
    })
    const pulled = value.docs[0]
    if (!pulled || !('update' in pulled)) throw new Error('nothing pulled')
    Y.applyUpdateV2(device.doc, pulled.update)
    expect(device.words).toBe('# Lines\none\n2\n')
  })
})
async function snapshotOf(id: string): Promise<Uint8Array> {
  const object = await env.NOTES.get(`crdt/${id}`)
  if (!object) throw new Error('no snapshot')
  return new Uint8Array(await object.arrayBuffer())
}
describe('a canvas on sync v2', () => {
  test('seeds as a device seeds it, and a v1 save of it lands as operations on its cards', async () => {
    const canvas: Canvas = {
      nodes: [{ id: 'a', type: 'text', x: 0, y: 0, width: 250, height: 60, text: 'One' }],
      edges: [],
      ink: [],
      at: { a: 1 },
      gone: {},
    }
    const id = await made('Board.canvas', writeCanvas(canvas))
    await prepare()
    await join(rooms.of(id).room, { id, spaceId: space, kind: 'plane' })
    await rooms.settle()
    expect(await snapshotOf(id)).toEqual(seedPlane(id, 1, readCanvas(writeCanvas(canvas))))
    const next: Canvas = {
      ...canvas,
      nodes: [{ ...canvas.nodes[0], text: 'One two' } as CanvasNode],
      at: { a: 2 },
    }
    const put = await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token,
      body: { content: writeCanvas(next), baseVersion: row(id).version },
    })
    expect(put.status, put.text).toBe(200)
    expect(await body(id)).toBe(writeCanvas(readCanvas(writeCanvas(next))))
  })
})
describe('the kept side', () => {
  test('the side a modal answer let go of is kept as a version, named after its person, never its device', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    env.db.prepare("update users set name = 'Ana Silva'").run()
    const kept = await call(env, '/v2/docs/keep', {
      token,
      body: { id, text: 'the words that lost\n', device: 'Laptop' },
    })
    expect(kept.status).toBe(200)
    const versions = await call(env, `/v1/notes/${id}/versions`, { token })
    const newest = (versions.json as unknown as { versions: { at: number; by: string }[] }).versions[0]
    expect(newest?.by).toBe('Ana Silva')
    const words = await call(env, `/v1/notes/${id}/versions/${String(newest?.at)}`, { token })
    expect(words.json.content).toBe('the words that lost\n')
  })
  test('a kept side counts against the pushes one person may make in a minute', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const user = env.db.prepare('select id from users').get() as { id: string }
    env.db
      .prepare('insert into limits (scope, key, count, until) values (?, ?, ?, ?)')
      .run('doc-push', user.id, 600, Date.now() + 60 * 1000)
    const over = await call(env, '/v2/docs/keep', {
      token,
      body: { id, text: 'one too many\n', device: 'Laptop' },
    })
    expect(over.status).toBe(429)
    const held = env.db.prepare('select count(*) as many from note_versions where note_id = ?')
    expect(held.get(id)).toEqual({ many: 1 })
  })
  test('kept sides are held to a number an hour of their own', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const user = env.db.prepare('select id from users').get() as { id: string }
    env.db
      .prepare('insert into limits (scope, key, count, until) values (?, ?, ?, ?)')
      .run('doc-keep', user.id, 200, Date.now() + 60 * 60 * 1000)
    const over = await call(env, '/v2/docs/keep', {
      token,
      body: { id, text: 'one too many this hour\n', device: 'Laptop' },
    })
    expect(over.status).toBe(429)
    const held = env.db.prepare('select count(*) as many from note_versions where note_id = ?')
    expect(held.get(id)).toEqual({ many: 1 })
  })
  test('a kept side past the account’s ceiling on versions is refused where it is written', async () => {
    const id = await made('Plan.md', 'one\n')
    await prepare()
    const { MOST_VERSION_BYTES } = await import('../src/sync-server/src/versions')
    env.db.prepare('update note_versions set size = 0').run()
    env.db.prepare('update note_versions set size = ? where note_id = ?').run(MOST_VERSION_BYTES - 4, id)
    const over = await call(env, '/v2/docs/keep', {
      token,
      body: { id, text: 'past the ceiling\n', device: 'Laptop' },
    })
    expect(over.status).toBe(507)
    const held = env.db.prepare('select count(*) as many from note_versions where note_id = ?')
    expect(held.get(id)).toEqual({ many: 1 })
    const fits = await call(env, '/v2/docs/keep', {
      token,
      body: { id, text: 'ok\n', device: 'Laptop' },
    })
    expect(fits.status).toBe(200)
  })
})
