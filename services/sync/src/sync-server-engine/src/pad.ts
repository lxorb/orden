import { Hono } from 'hono'
import * as Y from 'yjs'
import { MOST_PAD_BYTES, padBase64, padBytes, padTradeOf, padWire } from '@orden/sync-core'
import {
  type App,
  askHub,
  type Env,
  newId,
  NOT_AN_OBJECT,
  type Note,
  now,
  objectBody,
  ROOM_AWAY,
  TOO_MANY_CHANGES,
  within,
} from '../../sync-server/src/api'
import { addNote, NoteTaken } from './notes'
import { newPadId, padIn } from './spaces/pad-id'
import type { Asking } from './spaces/space'
import { deviceOf } from './sync2/device'
import { pullDocs, pushDocs } from './sync2/docs'

const NOT_A_PAD_CHANGE = 'that is not a change to the scratchpad'
const STARTED_ANEW = 'the scratchpad of this account goes on in a newer version of Orden'
const TOO_LARGE = 'that makes the scratchpad larger than an account keeps'
const MOST_ROWS = 16
const NAME = 'Scratchpad'
const BY_THE_ACCOUNT = 'pad'
const MOST_ROUNDS = 4
const FIRST_EPOCH = 1
const ITS_NOTE = `from spaces sp join notes n on n.space_id = sp.id where sp.user_id = ?1 and ${padIn('sp.id')}`
const NO_NOTE_YET = `not exists (select 1 ${ITS_NOTE})`
interface Held {
  doc: Y.Doc
  last: number
  rows: number
}
async function held(env: Env, userId: string): Promise<Held> {
  const { results } = await env.DB.prepare('select seq, body from pad_updates where user_id = ? order by seq')
    .bind(userId)
    .all<{ seq: number; body: string }>()
  const doc = new Y.Doc()
  for (const row of results) {
    const bytes = padBytes(row.body)
    if (bytes) Y.applyUpdateV2(doc, bytes)
  }
  return { doc, last: results.at(-1)?.seq ?? 0, rows: results.length }
}
function taken(doc: Y.Doc, update: Uint8Array): Uint8Array[] | null {
  const fresh: Uint8Array[] = []
  const heard = (one: Uint8Array) => fresh.push(one)
  doc.on('updateV2', heard)
  try {
    if (update.length) Y.applyUpdateV2(doc, update)
    return fresh
  } catch {
    return null
  } finally {
    doc.off('updateV2', heard)
  }
}
function diffed(doc: Y.Doc, sv: Uint8Array): Uint8Array | null {
  try {
    return Y.encodeStateAsUpdateV2(doc, sv)
  } catch {
    return null
  }
}
async function kept(env: Env, userId: string, by: string, was: Held, fresh: Uint8Array[]): Promise<boolean> {
  const full = was.rows + 1 >= MOST_ROWS
  const [written] = await env.DB.batch([
    env.DB.prepare(`insert into pad_updates (user_id, body, at, by) select ?1, ?2, ?3, ?4 where ${NO_NOTE_YET}`).bind(
      userId,
      padBase64(full ? Y.encodeStateAsUpdateV2(was.doc) : Y.mergeUpdatesV2(fresh)),
      now(),
      by,
    ),
    env.DB.prepare(`delete from pad_updates where user_id = ?1 and seq <= ?2 and ${NO_NOTE_YET}`).bind(
      userId,
      full ? was.last : -1,
    ),
  ])
  return (written?.meta.changes ?? 0) > 0
}
const noteOf = (env: Env, userId: string): Promise<Note | null> =>
  env.DB.prepare(`select n.* ${ITS_NOTE}`).bind(userId).first<Note>()
async function noteMade(env: Env, userId: string): Promise<Note> {
  const already = await noteOf(env, userId)
  if (already) return already
  await env.DB.prepare(
    `insert into spaces (id, user_id, name, position, created_at, updated_at, prepared_at, mended_at)
     select ?2, ?1, ?3, 0, ?4, ?4, ?4, ?4
      where not exists (select 1 from spaces where user_id = ?1 and ${padIn('id')})`,
  )
    .bind(userId, newPadId(), NAME, now())
    .run()
  const space = await env.DB.prepare(`select id from spaces where user_id = ?1 and ${padIn('id')}`)
    .bind(userId)
    .first<{ id: string }>()
  if (!space) throw new Error('the space of a scratchpad was not made')
  try {
    return await addNote(env, space.id, `${NAME}.md`, '')
  } catch (wrong) {
    const made = wrong instanceof NoteTaken && (await noteOf(env, userId))
    if (made) return made
    throw wrong
  }
}
interface InNote {
  doc: Y.Doc
  keep(): Promise<'kept' | 'large' | 'away'>
}
async function inNote(env: Env, who: Asking, note: Note): Promise<InNote | null> {
  const { id, epoch = 0 } = note
  const doc = new Y.Doc()
  const [held] = (await pullDocs(env, who, [{ id, epoch, sv: Y.encodeStateVector(doc) }])) ?? []
  if (!held || !('update' in held)) return null
  Y.applyUpdateV2(doc, held.update)
  let base = Y.encodeStateVector(doc)
  let { seq } = held
  const keep = async () => {
    for (let round = 0; round < MOST_ROUNDS; round++) {
      const update = Y.encodeStateAsUpdateV2(doc, base)
      const push = { id, push: newId(), epoch, seq, base, update, at: now() }
      const [said] = await pushDocs(env, who, BY_THE_ACCOUNT, [push])
      if (said && 'ok' in said) return 'kept'
      if (!said || !('moved' in said)) return said && 'refused' in said && said.refused === 'large' ? 'large' : 'away'
      Y.applyUpdateV2(doc, said.moved)
      base = said.sv
      seq = said.seq
    }
    return 'away'
  }
  return { doc, keep }
}
export const pad = new Hono<App>()
pad.put('/', async (context) => {
  const user = context.get('user').id
  const note = await noteMade(context.env, user)
  const place = { space: note.space_id, note: note.id }
  if (note.epoch !== FIRST_EPOCH) return context.json(place)
  const before = await held(context.env, user)
  const open = await inNote(context.env, context.get('who'), note)
  if (!open) return context.json({ error: ROOM_AWAY }, 503, { 'retry-after': '1' })
  const owed = taken(open.doc, Y.encodeStateAsUpdateV2(before.doc))
  if (owed?.length && (await open.keep()) !== 'kept') {
    return context.json({ error: ROOM_AWAY }, 503, { 'retry-after': '1' })
  }
  return context.json(place)
})
pad.post('/', async (context) => {
  const body = await objectBody(context)
  if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
  const trade = padTradeOf(body)
  if (!trade) return context.json({ error: NOT_A_PAD_CHANGE }, 400)
  if (trade.update.length > MOST_PAD_BYTES) return context.json({ error: TOO_LARGE }, 413)
  const user = context.get('user').id
  const note = await noteOf(context.env, user)
  if (note && note.epoch !== FIRST_EPOCH) return context.json({ error: STARTED_ANEW }, 409)
  const was = await held(context.env, user)
  const open = note && (await inNote(context.env, context.get('who'), note))
  if (note && !open) return context.json({ error: ROOM_AWAY }, 503, { 'retry-after': '1' })
  const doc = open?.doc ?? was.doc
  const owed = open ? taken(doc, Y.encodeStateAsUpdateV2(was.doc)) : []
  const fresh = taken(doc, trade.update)
  if (!owed || !fresh || !diffed(doc, trade.sv)) return context.json({ error: NOT_A_PAD_CHANGE }, 400)
  if (fresh.length || owed.length) {
    if (!open && Y.encodeStateAsUpdateV2(doc).length > MOST_PAD_BYTES) {
      return context.json({ error: TOO_LARGE }, 413)
    }
    if (!(await within(context.env, 'doc-push', user))) {
      return context.json({ error: TOO_MANY_CHANGES }, 429)
    }
    const from = await deviceOf(context)
    const done = open ? await open.keep() : (await kept(context.env, user, from, was, fresh)) ? 'kept' : 'away'
    if (done === 'large') return context.json({ error: TOO_LARGE }, 413)
    if (done === 'away') return context.json({ error: ROOM_AWAY }, 503, { 'retry-after': '1' })
    await askHub(context.env, user, 'pad', { 'x-orden-from': from }).catch(() => null)
  }
  return context.json(padWire({ update: Y.encodeStateAsUpdateV2(doc, trade.sv), sv: Y.encodeStateVector(doc) }))
})
