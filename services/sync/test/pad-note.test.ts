import { subprotocol, TEXT } from '@orden/rooms'
import { type FeedPage, type OpsResponse, padTradeOf, padWire, type PullResponse } from '@orden/sync-core'
import { beforeEach, describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { app } from '../src/index'
import { call, joined, pastGuest, rpc, signIn, type TestEnv, testEnv, toolSays } from './harness'
import { connect, hubs } from './hub-fakes'
import { framed, type Live, live } from './sync2'

const OWNER = 'owner@example.com'
const WORDS = 'canary milk'
interface PadPlace {
  space: string
  note: string
}
let env: TestEnv
let rooms: Live
let owner: string
beforeEach(async () => {
  env = testEnv()
  rooms = live(env)
  owner = await signIn(env, OWNER)
})
async function trade(doc: Y.Doc, token = owner): Promise<number> {
  const body = padWire({ sv: Y.encodeStateVector(doc), update: Y.encodeStateAsUpdateV2(doc) })
  const { status, json } = await call(env, '/v2/pad', { token, body })
  const got = padTradeOf(json)
  if (got) Y.applyUpdateV2(doc, got.update)
  return status
}
const opened = (token = owner) => call<PadPlace>(env, '/v2/pad', { token, method: 'PUT' })
const said = (doc: Y.Doc) => doc.getText(TEXT).toJSON()
async function pulled(note: string, token = owner, epoch = 1) {
  const asked = { docs: [{ id: note, epoch, sv: Y.encodeStateVector(new Y.Doc()) }] }
  return (await framed<PullResponse>(env, '/v2/docs/pull', token, asked)).value.docs[0]
}
async function inTheNote(note: string, epoch = 1): Promise<string> {
  await rooms.settle()
  const answer = await pulled(note, owner, epoch)
  const doc = new Y.Doc()
  if (answer && 'update' in answer) Y.applyUpdateV2(doc, answer.update)
  return said(doc)
}
const rows = (sql: string) => env.db.prepare(sql).all() as Record<string, unknown>[]
const written = (doc: Y.Doc, at: number, words: string) => doc.getText(TEXT).insert(at, words)

describe('the scratchpad as a note', () => {
  test('is made once, and holds what the devices traded before, once', async () => {
    const old = new Y.Doc()
    written(old, 0, 'bread and milk')
    await trade(old)
    old.getText(TEXT).delete(0, 10)
    await trade(old)
    const [one, other] = await Promise.all([opened(), opened()])
    expect(other.json).toEqual(one.json)
    expect((await opened()).json).toEqual(one.json)
    const { space, note } = one.json
    expect(await inTheNote(note)).toBe('milk')
    expect(rows(`select id from spaces where id like 'pad-%'`)).toEqual([{ id: space }])
    expect(rows(`select id, path from notes where space_id = '${space}'`)).toEqual([
      { id: note, path: 'Scratchpad.md' },
    ])
    const { value } = await framed<FeedPage>(env, `/v2/spaces/${space}/feed?since=0`, owner)
    expect(value.items.map((one) => one.id)).toEqual([note])
    expect(value.index).toBeUndefined()
  })
  test('is what an app that only trades reads and writes, and the old rows stand still', async () => {
    const old = new Y.Doc()
    written(old, 0, 'milk')
    await trade(old)
    const { note } = (await opened()).json
    const before = rows('select * from pad_updates')
    written(old, 4, ' eggs')
    expect(await trade(old)).toBe(200)
    expect(await inTheNote(note)).toBe('milk eggs')
    const second = new Y.Doc()
    await trade(second)
    written(second, 0, 'oat ')
    written(old, 9, ' bread')
    await Promise.all([trade(second), trade(old)])
    await rooms.settle()
    await trade(old)
    await trade(second)
    expect([said(old), said(second), await inTheNote(note)]).toEqual(Array(3).fill('oat milk eggs bread'))
    expect(rows('select * from pad_updates')).toEqual(before)
  })
  test('loses nothing to a trade that is under way while the note is made', async () => {
    const old = new Y.Doc()
    for (let at = 0; at < 15; at++) {
      written(old, 0, `${at} `)
      await trade(old)
    }
    const before = said(old)
    const traded = rows('select * from pad_updates')
    written(old, 0, 'last ')
    env.beforeBatch(/insert into pad_updates/, async () => {
      await opened()
    })
    expect(await trade(old)).toBe(503)
    expect(rows('select * from pad_updates')).toEqual(traded)
    const { note } = (await opened()).json
    expect(await inTheNote(note)).toBe(before)
    expect(await trade(old)).toBe(200)
    expect(await inTheNote(note)).toBe(`last ${before}`)
  })
  test('goes on from where a cut left it', async () => {
    const old = new Y.Doc()
    written(old, 0, WORDS)
    await trade(old)
    const { ROOMS } = rooms
    env.ROOMS = { idFromName: () => 'x', get: () => ({ fetch: () => Promise.reject(new Error('cut')) }) } as never
    expect((await opened()).status).toBe(503)
    env.ROOMS = ROOMS
    const again = new Y.Doc()
    expect(await trade(again)).toBe(200)
    expect(said(again)).toBe(WORDS)
    expect(await inTheNote((await opened()).json.note)).toBe(WORDS)
  })
  test('shows an app that only trades what another wrote a moment ago, before the note is saved', async () => {
    const [desk, phone] = [new Y.Doc(), new Y.Doc()]
    written(desk, 0, 'milk')
    await trade(desk)
    await opened()
    await rooms.settle()
    for (const words of [' eggs', ' bread']) {
      written(desk, said(desk).length, words)
      await trade(desk)
      await trade(phone)
      expect(said(phone)).toBe(said(desk))
    }
  })
  test('tells the devices of what is written in the note as news of the scratchpad, not of a space', async () => {
    const { note } = (await opened()).json
    await rooms.settle()
    const running = hubs(env)
    env.HUB = running.HUB
    const [{ id: who } = { id: '' }] = rows('select id from users') as { id: string }[]
    const phone = connect(running.of(who).hub, { device: 'phone', who })
    const held = await pulled(note)
    if (!held || !('update' in held)) throw new Error('the note was not read')
    const doc = new Y.Doc()
    const base = Y.encodeStateVector(doc)
    written(doc, 0, WORDS)
    const push = { id: note, push: 'p', epoch: 1, seq: held.seq, base, update: Y.encodeStateAsUpdateV2(doc), at: 1 }
    await framed(env, '/v2/docs/push', owner, { docs: [push] })
    await rooms.settle()
    expect(phone.take()).toEqual([{ t: 'pad' }])
  })
  test('takes no words of the old history once the note has started anew', async () => {
    const old = new Y.Doc()
    written(old, 0, 'long gone')
    await trade(old)
    const place = (await opened()).json
    old.getText(TEXT).delete(0, 9)
    written(old, 0, WORDS)
    await trade(old)
    await rooms.settle()
    env.db.prepare('update notes set epoch = 2, epoch_base = hash where id = ?').run(place.note)
    expect((await opened()).json).toEqual(place)
    expect(await trade(old)).toBe(409)
    expect(said(old)).toBe(WORDS)
    expect(await inTheNote(place.note, 2)).toBe(WORDS)
  })
})

const DOORS = [
  'GET /v1/notes/:id/versions',
  'GET /v1/notes/:id/versions/:at',
  'GET /v2/spaces/:space/feed',
  'POST /v2/spaces/:space/ops',
  'POST /v2/spaces/:space/prepare',
].map((route) => `owner ${route}`)
const ENDS_THE_CALLER = /\/v1\/(auth|sessions|account|second|mcp)|\/oauth|\/v2\/pad/
const TAKES_ANY_WORD = ['POST /v1/feedback', 'POST /v1/spaces', 'PUT /v1/protected/spaces/:id']
const routes = () =>
  [
    ...new Set(
      app.routes
        .filter((one) => one.method !== 'ALL' && !ENDS_THE_CALLER.test(one.path))
        .map((one) => `${one.method} ${one.path}`),
    ),
  ].filter((one) => !TAKES_ANY_WORD.includes(one))
const PARAM = /:\w+(\{[^}]*\})?/g
function bodyWith(space: string, note: string) {
  return {
    ...{ space, spaceId: space, space_id: space, to: space, from: space, into: space, order: [space], spaces: [space] },
    ...{ note, noteId: note, item: note, file: note, id: note, ids: [note], notes: [note], term: note },
    ...{ name: 'Taken', path: 'Scratchpad.md', content: 'taken', email: 'stranger@example.com', role: 'write' },
    ...{ on: true, mode: 'open', hash: 'a'.repeat(64), protected: { '': 'device' }, bookmarks: [], text: 'taken' },
  }
}
describe('a scratchpad is not there for anybody else', () => {
  let pad: PadPlace
  let callers: Record<string, string>
  beforeEach(async () => {
    const doc = new Y.Doc()
    written(doc, 0, WORDS)
    await trade(doc)
    pad = (await opened()).json
    await rooms.settle()
    const { json } = await call(env, '/v1/spaces', { token: owner, body: { name: 'Shared' } })
    const shared = json.space.id
    callers = {
      owner,
      stranger: await signIn(env, 'stranger@example.com'),
      member: await joined(env, owner, shared, 'member@example.com'),
      guest: (await pastGuest(env, shared)).token,
      agent: (await call(env, '/v1/mcp/token', { token: owner, body: { readOnly: false } })).json.token,
    }
  })
  test('on any route: each answers as for one that does not exist', async () => {
    const missing = { space: `pad-${crypto.randomUUID()}`, note: crypto.randomUUID() }
    const naming = () =>
      rows("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'").flatMap(({ name }) =>
        rows(`select * from "${String(name)}"`).filter((row) => Object.values(row).includes(pad.space)),
      )
    const before = naming()
    const found: string[] = []
    for (const [who, token] of Object.entries(callers)) {
      for (const route of routes()) {
        const [method = '', path = ''] = route.split(' ')
        for (const first of ['space', 'note'] as const) {
          const answers = []
          for (const asked of [pad, missing]) {
            let at = 0
            const filled = path.replace(PARAM, () => (at++ ? asked.note : asked[first]))
            const body = ['GET', 'HEAD'].includes(method) ? undefined : bodyWith(asked.space, asked.note)
            const { status, text } = await call(env, filled, { token, method, ...(body ? { body } : {}) })
            answers.push(`${status} ${text.replaceAll(asked.space, 'SPACE').replaceAll(asked.note, 'NOTE')}`)
          }
          const [real = '', none = ''] = answers
          if (real !== none || real.includes(WORDS)) found.push(`${who} ${route}`)
        }
      }
    }
    expect([...new Set(found)].sort()).toEqual(DOORS)
    expect(naming()).toEqual(before)
  })
  test('in the documents, the room and the tools of an agent', async () => {
    const doc = new Y.Doc()
    written(doc, 0, 'taken')
    for (const [who, token] of Object.entries(callers)) {
      const mine = who === 'owner'
      const answer = await pulled(pad.note, token)
      expect(answer && 'update' in answer, `${who} pulls`).toBe(mine)
      const door = await call(env, `/rooms/${pad.note}`, {
        headers: { upgrade: 'websocket', 'sec-websocket-protocol': `${subprotocol(token)}, orden.closes` },
      })
      if (!mine) expect(door.shut?.code, `${who} knocks`).toBeGreaterThan(4400)
      if (mine) continue
      const docs = [
        {
          id: pad.note,
          push: 'p',
          epoch: 1,
          seq: 0,
          base: new Uint8Array([0]),
          update: Y.encodeStateAsUpdateV2(doc),
          at: 1,
        },
      ]
      await framed(env, '/v2/docs/push', token, { docs })
      await framed(env, '/v2/docs/keep', token, { id: pad.note, text: 'taken', device: 'x' })
    }
    expect(await inTheNote(pad.note)).toBe(WORDS)
    const agent = callers.agent ?? ''
    const { json } = await rpc(env, agent, 'tools/list')
    for (const { name } of json.result.tools) {
      for (const args of [{}, { query: 'canary' }]) {
        expect(await toolSays(env, agent, name, args), name).not.toMatch(/Scratchpad|canary milk/)
      }
      for (const space of [pad.space, 'Scratchpad']) {
        const answer = await toolSays(env, agent, name, { space, path: 'Scratchpad.md', query: 'canary', id: pad.note })
        expect(answer, name).not.toMatch(/canary milk|pad-/)
      }
    }
  })
  test('not even with a seat that no door gives, in the space or on the note', async () => {
    const member = callers.member ?? ''
    for (const item of ['', pad.note]) {
      env.db
        .prepare(
          `insert into space_members (space_id, email, item, role, created_at, joined_at)
           values (?, 'member@example.com', ?, 'write', 1, 1)`,
        )
        .run(pad.space, item)
      const feed = await call(env, `/v2/spaces/${pad.space}/feed?since=0`, { token: member })
      expect(feed.status, item).toBe(404)
      expect(await pulled(pad.note, member), item).toEqual({ id: pad.note, refused: 'gone' })
      const door = await call(env, `/rooms/${pad.note}`, {
        headers: { upgrade: 'websocket', 'sec-websocket-protocol': `${subprotocol(member)}, orden.closes` },
      })
      expect(door.shut?.code, item).toBeGreaterThan(4400)
      env.db.prepare('delete from space_members where space_id = ?').run(pad.space)
    }
  })
  test('and not even its owner can take the note away or put another beside it', async () => {
    const { space, note } = pad
    const before = rows(`select id, name, deleted from notes where space_id = '${space}'`)
    const ops = [
      { op: 'a', t: 'delete', id: note, seen: 99 },
      { op: 'b', t: 'rename', id: note, name: 'Other.md', seen: 99 },
      { op: 'c', t: 'create', id: 'other', parent: null, name: 'Other.md', kind: 'note', seen: 99 },
      { op: 'd', t: 'mkdir', id: 'folder', parent: null, name: 'Folder', seen: 99 },
    ]
    const { json } = await call<OpsResponse>(env, `/v2/spaces/${space}/ops`, { token: owner, body: { ops } })
    expect(json.results).toEqual(ops.map(({ op }) => ({ op, refused: 'role' })))
    expect(rows(`select id, name, deleted from notes where space_id = '${space}'`)).toEqual(before)
  })
  test('and nobody can make a space that passes for one', async () => {
    const id = `pad-${crypto.randomUUID()}`
    expect((await call(env, '/v1/spaces', { token: owner, body: { name: 'Mine', id } })).status).toBe(400)
  })
})
