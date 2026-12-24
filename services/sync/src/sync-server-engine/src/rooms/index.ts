import { Hono } from 'hono'
import {
  askObject,
  cacheRow,
  type Env,
  erasedOf,
  hooks,
  inRounds,
  inTime,
  isOneOf,
  ITEM_HEADER,
  LATE,
  PUSHER_HEADER,
  named,
  NO_SUCH_NOTE,
  note,
  type Note,
  now,
  offeredOf,
  openDoor,
  type People,
  ROOM_AWAY,
  sha256,
  shutDoor,
  SIGN_IN,
  under,
  WRITTEN_HEADER,
} from '../../../sync-server/src/api'
import { isChatTarget } from '@orden/markdown/links'
import { subprotocol, tokenOf, tokenProtocolOf } from '@orden/rooms'
import { deviceOffered, frame, NOT_THERE, ROOM_V2, SIGNED_OUT } from '@orden/sync-core'
import { memberSeen } from '../spaces/seen'
import { EMPTY_HASH } from '../sync2/tree'
import { knockOf } from './access'
import { noteKind } from './kind'
import type { Ingested } from './room'

export function tellRoom(
  env: Env,
  noteId: string,
  headers: Record<string, string>,
  failed?: (error: unknown) => void,
): Promise<Response | null> {
  return askObject(env.ROOMS, noteId, () => new Request(`https://rooms.invalid/${noteId}`, { headers }), failed)
}
export const rooms = new Hono<{ Bindings: Env }>()
rooms.get('/:noteId', async (context) => {
  if (context.req.header('upgrade')?.toLowerCase() !== 'websocket') {
    return context.json({ error: 'a room is a websocket' }, 426)
  }
  const offered = context.req.header('sec-websocket-protocol')
  const token = tokenOf(offered)
  const noteId = context.req.param('noteId')
  const hash = await sha256(token ?? '')
  const allowed = await knockOf(context.env, noteId, hash, deviceOffered(offered)?.device ?? '')
  if (!allowed) return shutDoor(offered, SIGNED_OUT, SIGN_IN)
  if (!allowed.space_id || isChatTarget(allowed.path ?? '')) return shutDoor(offered, NOT_THERE, NO_SUCH_NOTE)
  const seer = allowed.guest ? { guest: allowed.guest } : allowed.email ? { email: allowed.email } : null
  if (seer && allowed.role !== 'owner') {
    await memberSeen(context.env, allowed.space_id, seer, ['', noteId], context.req.raw.cf, now())
  }
  if (!context.env.ROOMS) return context.json({ error: 'rooms are not running here' }, 503)
  let wrong: unknown = new Error('the room did not take the socket')
  const answer = await tellRoom(
    context.env,
    noteId,
    {
      upgrade: 'websocket',
      'x-orden-note': noteId,
      'x-orden-space': allowed.space_id,
      'x-orden-kind': noteKind({
        path: allowed.path ?? '',
        kind: allowed.kind,
        epoch: allowed.epoch,
      }),
      'x-orden-write': allowed.role === 'write' || allowed.role === 'owner' ? 'yes' : 'no',
      ...(allowed.whole === 1 ? {} : { [ITEM_HEADER]: 'yes' }),
      'x-orden-who': allowed.who,
      'x-orden-login': hash,
      'x-orden-epoch': String(allowed.epoch ?? 0),
      'x-orden-v2': offeredOf(offered).includes(ROOM_V2) ? 'yes' : 'no',
      'x-orden-device-id': allowed.guest ? `guest:${allowed.guest}` : (allowed.bound ?? `session:${hash.slice(0, 16)}`),
    },
    (error) => {
      wrong = error
    },
  )
  const opened = openDoor(answer, tokenProtocolOf(offered) ?? subprotocol(token ?? ''))
  if (opened) return opened
  note(`room ${noteId}`, wrong, context.req.header('cf-ray') ?? null)
  return context.json({ error: ROOM_AWAY }, 503, { 'retry-after': '1' })
})
export type RoomAsk = 'push' | 'pull' | 'ingest'
export const ROOM_PATIENCE = 15_000
export async function askRoom(
  env: Env,
  target: { id: string; space_id: string; path: string; kind?: string; epoch?: number },
  ask: RoomAsk,
  body: Uint8Array,
  vouches = false,
  pusher = '',
): Promise<Response | typeof LATE | null> {
  const headers = {
    'x-orden-doc': ask,
    'x-orden-note': target.id,
    'x-orden-space': target.space_id,
    'x-orden-kind': noteKind(target),
    'x-orden-epoch': String(target.epoch ?? 0),
    ...(vouches ? {} : { [ITEM_HEADER]: 'yes' }),
    ...(pusher ? { [PUSHER_HEADER]: pusher } : {}),
  }
  const request = () => new Request(`https://rooms.invalid/${target.id}`, { method: 'POST', headers, body })
  const answer = askObject(env.ROOMS, target.id, request, undefined, Date.now() + ROOM_PATIENCE)
  return await inTime(answer, ROOM_PATIENCE)
}
const WOKEN = 'room-woken'
const WOKEN_AT_MOST = 100
const WOKEN_FOR = 365 * 24 * 60 * 60 * 1000
export async function wakeMissed(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    `select * from notes where epoch > 1 and epoch_base = ?1 and hash <> ?1 and deleted = 0
        and kind not in ('canvas', 'pages')
        and not exists (select 1 from cached where scope = ?2 and key = notes.id) limit ?3`,
  )
    .bind(EMPTY_HASH, WOKEN, WOKEN_AT_MOST)
    .all<Note>()
  await inRounds(results, async (one) => {
    const answer = await askRoom(env, one, 'pull', frame({}))
    if (answer instanceof Response && answer.ok) await cacheRow(env, WOKEN, one.id, '', WOKEN_FOR).run()
  })
}
export async function ingestInto(
  env: Env,
  target: Note,
  text: string,
  writer: { device?: string; base?: number; vouches?: boolean; who?: string },
): Promise<Ingested | null> {
  const { vouches, who, ...said } = writer
  const body = new TextEncoder().encode(JSON.stringify({ text, ...said }))
  const answer = await askRoom(env, target, 'ingest', body, vouches, who)
  if (answer === LATE || !answer?.ok) return null
  return await answer.json<Ingested>()
}
export async function writtenPastRoom(env: Env, noteId: string): Promise<void> {
  if (!env.ROOMS) return
  const open = await env.DB.prepare('select 1 from room_sockets where note_id = ? limit 1')
    .bind(noteId)
    .first()
    .catch(() => null)
  if (open) await tellRoom(env, noteId, { [WRITTEN_HEADER]: 'yes' })
}
export async function roomsRevoked(
  env: Env,
  spaceId: string,
  people: People,
  role: 'none' | 'read' | 'write',
  item = '',
): Promise<void> {
  if (!people.length) return
  await hooks().machines.machinesRevoked(env, spaceId, item)
  await hooks().chats.chatsRevoked(env, spaceId, people, role, item)
  const { results } = await env.DB.prepare(
    `select note_id, who from room_sockets
      where space_id = ?1 and ${isOneOf('who', '?2')} and (?3 = '' or ${under('?1', '?3', 'note_id')})`,
  )
    .bind(spaceId, named(people), item)
    .all<Open>()
  await closeRooms(env, results, role)
}
export async function sharedTreeMoved(env: Env, spaceId: string): Promise<void> {
  const { results } = await env.DB.prepare(
    `select u.id as who from space_members m join users u on u.email = m.email
      where m.space_id = ?1 and m.item <> ''
     union select guest_id from guest_members where space_id = ?1 and item <> ''`,
  )
    .bind(spaceId)
    .all<{ who: string }>()
  await roomsRevoked(
    env,
    spaceId,
    results.map((one) => one.who),
    'none',
  )
}
interface Open {
  note_id: string
  who: string
}
export async function closeRooms(
  env: Env,
  open: readonly Open[],
  role: 'none' | 'read' | 'write' = 'none',
): Promise<void> {
  await inRounds(open, (one) => tellRoom(env, one.note_id, { 'x-orden-revoked': one.who, 'x-orden-role': role }))
}
export async function eraseRooms(env: Env, noteIds: readonly string[]): Promise<string[]> {
  return await erasedOf(env.ROOMS, noteIds, (noteId) => tellRoom(env, noteId, { 'x-orden-erase': 'yes' }))
}
export async function roomsSignedOut(env: Env, who: string): Promise<void> {
  const rooms = await env.DB.prepare('select note_id, who from room_sockets where who = ?').bind(who).all<Open>()
  const chats = await env.DB.prepare('select chat_id, who from chat_sockets where who = ?')
    .bind(who)
    .all<{ chat_id: string; who: string }>()
  await closeRooms(env, rooms.results)
  await hooks().chats.closeChats(env, chats.results)
}
