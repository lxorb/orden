import { Hono } from 'hono'
import {
  askObject,
  chunks,
  type Env,
  erasedOf,
  heldUnder,
  hooks,
  inTime,
  ITEM_HEADER,
  LATE,
  PUSHER_HEADER,
  keptFrom,
  NO_SUCH_NOTE,
  note,
  type Note,
  now,
  offeredOf,
  openDoor,
  ROOM_AWAY,
  sha256,
  shutDoor,
  SIGN_IN,
  under,
  WRITTEN_HEADER,
} from '../../../sync-server/src/api'
import { isChatTarget } from '@orden/markdown/links'
import { subprotocol, tokenOf, tokenProtocolOf } from '@orden/rooms'
import { deviceOffered, NOT_THERE, ROOM_V2, SIGNED_OUT } from '@orden/sync-core'
import { boundDevice } from '../hub/devices'
import { memberSeen } from '../spaces/seen'
import { SIGNED_IN_AS } from './access'
import { noteKind } from './kind'
import type { Ingested } from './room'

const ALLOWED = `with ${SIGNED_IN_AS},
reached as (
  select n.space_id as space_id,
         n.path as path,
         n.epoch as epoch,
         n.kind as kind,
         case when sp.user_id = me.user_id then 'owner'
              when 'write' in (coalesce(ms.role, ''), coalesce(mi.role, ''), coalesce(gi.role, '')) then 'write'
              else 'read' end as role,
         case when sp.user_id = me.user_id or ms.role = 'write' then 1 else 0 end as whole
    from me
    join notes n on n.id = ?3 and n.deleted = 0
    join spaces sp on sp.id = n.space_id and sp.deleted = 0
    left join space_members ms on ms.space_id = sp.id and ms.email = me.email and ms.item = ''
    left join space_members mi on ${heldUnder('mi', false, 'me.email', 'sp.id', 'n.id')}
    left join guest_members gi on ${heldUnder('gi', true, 'me.guest_id', 'sp.id', 'n.id')}
   where (sp.user_id = me.user_id or ms.role is not null or mi.role is not null or gi.role is not null)
     and not ${keptFrom('n', 'coalesce(me.user_id, me.guest_id)')}
)
select coalesce(me.user_id, me.guest_id) as who, me.guest_id as guest, me.email as email,
       ${boundDevice('me.session_id', 'me.user_id', '?4')} as bound, reached.*
  from me left join reached`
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
  const allowed = await context.env.DB.prepare(ALLOWED)
    .bind(hash, now(), noteId, deviceOffered(offered)?.device ?? '')
    .first<{
      who: string | null
      guest: string | null
      email: string | null
      bound: string | null
      space_id: string | null
      path: string | null
      epoch: number | null
      kind: string | null
      role: string | null
      whole: number | null
    }>()
  if (!allowed?.who) return shutDoor(offered, SIGNED_OUT, SIGN_IN)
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
  return await inTime(askObject(env.ROOMS, target.id, request), ROOM_PATIENCE)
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
const MOST_OPEN = 50
export async function roomsRevoked(
  env: Env,
  spaceId: string,
  who: string | null,
  role: 'none' | 'read',
  item = '',
): Promise<void> {
  await hooks().machines.machinesRevoked(env, spaceId, who, role, item)
  if (who) await hooks().chats.chatsRevoked(env, spaceId, who, role, item)
  if (!env.ROOMS || !who) return
  let after: string | undefined = ''
  while (after !== undefined) {
    const { results }: D1Result<{ note_id: string }> = await env.DB.prepare(
      `select note_id from room_sockets
        where space_id = ?1 and who = ?2 and (?3 = '' or ${under('?1', '?3', 'note_id')}) and note_id > ?4
        order by note_id limit ?5`,
    )
      .bind(spaceId, who, item, after, MOST_OPEN)
      .all<{ note_id: string }>()
    await Promise.all(
      results.map(({ note_id: noteId }) => tellRoom(env, noteId, { 'x-orden-revoked': who, 'x-orden-role': role })),
    )
    after = results.length < MOST_OPEN ? undefined : results.at(-1)?.note_id
  }
}
export async function sharedTreeMoved(env: Env, spaceId: string): Promise<void> {
  if (!env.ROOMS && !env.CHATS && !env.MACHINES) return
  const { results } = await env.DB.prepare(
    `select distinct s.who from (select who from room_sockets where space_id = ?1
                                 union select who from chat_sockets where space_id = ?1) s
      where s.who in (select u.id from space_members m join users u on u.email = m.email
                       where m.space_id = ?1 and m.item <> ''
                      union select g.guest_id from guest_members g where g.space_id = ?1 and g.item <> '')`,
  )
    .bind(spaceId)
    .all<{ who: string }>()
  for (const { who } of results) await roomsRevoked(env, spaceId, who, 'none')
}
export async function spaceEnded(env: Env, spaceId: string): Promise<void> {
  const { results } = await env.DB.prepare(
    `with terms as (
       select 1 from term_sessions t join notes n on n.id = t.term and t.term <> t.session
        where n.space_id = ?1 and t.ended_at is null limit 1
     )
     select who from room_sockets where space_id = ?1
     union select who from chat_sockets where space_id = ?1
     union select u.id from space_members m join users u on u.email = m.email
            where m.space_id = ?1 and exists (select 1 from terms)
     union select g.guest_id from guest_members g
            where g.space_id = ?1 and g.joined_at is not null and exists (select 1 from terms)`,
  )
    .bind(spaceId)
    .all<{ who: string }>()
  for (const { who } of results) await roomsRevoked(env, spaceId, who, 'none')
}
export async function closeRooms(env: Env, open: readonly { note_id: string; who: string }[]): Promise<void> {
  for (const round of chunks(open, MOST_OPEN)) {
    await Promise.all(
      round.map((one) => tellRoom(env, one.note_id, { 'x-orden-revoked': one.who, 'x-orden-role': 'none' })),
    )
  }
}
export async function eraseRooms(env: Env, noteIds: readonly string[]): Promise<string[]> {
  return await erasedOf(env.ROOMS, noteIds, (noteId) => tellRoom(env, noteId, { 'x-orden-erase': 'yes' }))
}
export async function roomsSignedOut(env: Env, who: string): Promise<void> {
  if ((!env.ROOMS && !env.CHATS) || !who) return
  const { results } = await env.DB.prepare(
    `select space_id from room_sockets where who = ?1
     union select space_id from chat_sockets where who = ?1`,
  )
    .bind(who)
    .all<{ space_id: string }>()
  for (const { space_id: spaceId } of results) {
    await roomsRevoked(env, spaceId, who, 'none')
  }
}
