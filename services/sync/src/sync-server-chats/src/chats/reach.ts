import type { Role, Who } from '@orden/chats'
import { type Env, heldUnder, under, type Whoever } from '../../../sync-server/src/api'

export interface Reached {
  chat: string
  space: string
  role: Role
  id: string
  guest: boolean
}
const reached = (me: string, chat: string) => `with ${me},
reached as (
  select ch.id as chat, sp.id as space,
         coalesce(me.user_id, me.guest_id) as id, (me.guest_id is not null) as guest,
         case when me.user_id is not null and sp.user_id = me.user_id then 'owner'
              when 'write' in (coalesce(ms.role, ''), coalesce(mi.role, ''), coalesce(gi.role, '')) then 'write'
              else 'read' end as role
    from me
    join chats ch on ch.id = ${chat} and ch.ended_at is null
    join spaces sp on sp.id = ch.space_id and sp.deleted = 0 and sp.chats = 1
    left join notes f on f.id = ch.file_id and f.space_id = ch.space_id and f.deleted = 0
    left join space_members ms on ms.space_id = sp.id and ms.email = me.email and ms.item = ''
    left join space_members mi on ${heldUnder('mi', false, 'me.email', 'sp.id', 'f.id')}
    left join guest_members gi on ${heldUnder('gi', true, 'me.guest_id', 'sp.id', 'f.id')}
   where (me.user_id is not null and sp.user_id = me.user_id) or ms.role is not null
      or mi.role is not null or gi.role is not null
)`
const TOKEN_ME = `me as (
  select u.id as user_id, u.email as email, null as guest_id
    from sessions s join users u on u.id = s.user_id
   where s.token_hash = ?1 and s.expires_at > ?2
  union all
  select null as user_id, null as email, s.guest_id as guest_id
    from guest_sessions s where s.token_hash = ?1 and s.expires_at > ?2
)`
const ASKING_ME = 'me as (select ?1 as user_id, ?2 as email, ?3 as guest_id)'
const PERSON_ME = `me as (
  select u.id as user_id, u.email as email, null as guest_id from users u
   where ?2 = 0 and u.id = ?1
  union all
  select null, null, g.id from guests g where ?2 = 1 and g.id = ?1
)`
const PICKED = 'select chat, space, role, id, guest from reached'
interface Row {
  chat: string | null
  space: string | null
  role: string | null
  id: string | null
  guest: number | null
}
function reachedOf(row: Row | null): Reached | null {
  if (!row?.chat || !row.space || !row.id) return null
  const role = row.role === 'owner' || row.role === 'write' ? row.role : 'read'
  return { chat: row.chat, space: row.space, role, id: row.id, guest: row.guest === 1 }
}
export function askingOf(who: Whoever): [string | null, string | null, string | null] {
  return who.kind === 'user' ? [who.user.id, who.user.email, null] : [null, null, who.guest.id]
}
export async function reachChat(env: Env, who: Whoever, chat: string): Promise<Reached | null> {
  const row = await env.DB.prepare(`${reached(ASKING_ME, '?4')} ${PICKED}`)
    .bind(...askingOf(who), chat)
    .first<Row>()
  return reachedOf(row)
}
export async function reachAs(env: Env, person: { id: string; guest: boolean }, chat: string): Promise<Reached | null> {
  const row = await env.DB.prepare(`${reached(PERSON_ME, '?3')} ${PICKED}`)
    .bind(person.id, person.guest ? 1 : 0, chat)
    .first<Row>()
  return reachedOf(row)
}
export async function reachByToken(
  env: Env,
  tokenHash: string,
  at: number,
  chat: string,
): Promise<{ live: boolean; reached: Reached | null }> {
  const row = await env.DB.prepare(`${reached(TOKEN_ME, '?3')} ${PICKED}`)
    .bind(tokenHash, at, chat)
    .first<Row>()
  if (row) return { live: true, reached: reachedOf(row) }
  const live = await env.DB.prepare(
    `select 1 as yes from sessions where token_hash = ?1 and expires_at > ?2
     union all select 1 from guest_sessions where token_hash = ?1 and expires_at > ?2`,
  )
    .bind(tokenHash, at)
    .first<{ yes: number }>()
  return { live: live !== null, reached: null }
}
export function hubIdOf(who: string): string {
  return who.slice(who.indexOf(':') + 1)
}
export const peopleIn = (chat: string) => `with c as (
  select sp.id as space_id, sp.user_id as owner, f.id as file_id
    from chats ch join spaces sp on sp.id = ch.space_id
    left join notes f on f.id = ch.file_id and f.space_id = ch.space_id and f.deleted = 0
   where ${chat}
),
people as (
  select owner as id, 0 as guest, 3 as rank from c
  union all
  select u.id, 0, case m.role when 'write' then 2 else 1 end
    from c join space_members m on m.space_id = c.space_id
                               and (m.item = '' or ${under('m.space_id', 'm.item', 'c.file_id')})
    join users u on u.email = m.email
  union all
  select g.guest_id, 1, case g.role when 'write' then 2 else 1 end
    from c join guest_members g on g.space_id = c.space_id
                               and g.item <> '' and ${under('g.space_id', 'g.item', 'c.file_id')}
                               and g.joined_at is not null
)`
const PEOPLE = `${peopleIn('ch.id = ?1 and ch.ended_at is null and sp.deleted = 0 and sp.chats = 1')}
select id, guest, max(rank) as rank from people group by id, guest`
const RANKED: readonly Role[] = ['read', 'write', 'owner']
export interface Reacher {
  who: Who
  id: string
  guest: boolean
  role: Role
}
export async function reaching(env: Env, chat: string): Promise<Reacher[]> {
  const { results } = await env.DB.prepare(PEOPLE).bind(chat).all<{ id: string; guest: number; rank: number }>()
  return results.map(({ id, guest, rank }) => ({
    who: guest === 1 ? `guest:${id}` : `user:${id}`,
    id,
    guest: guest === 1,
    role: RANKED[rank - 1] ?? 'read',
  }))
}
export async function blockersOf(env: Env, author: Who): Promise<Set<string>> {
  if (author.startsWith('program:')) return new Set()
  const { results } = await env.DB.prepare('select user_id from chat_blocks where blocked = ?')
    .bind(author)
    .all<{ user_id: string }>()
  return new Set(results.map((one) => one.user_id))
}
export async function blockedBy(env: Env, person: { id: string; guest: boolean } | null): Promise<Set<Who>> {
  if (!person || person.guest) return new Set()
  const { results } = await env.DB.prepare('select blocked from chat_blocks where user_id = ?')
    .bind(person.id)
    .all<{ blocked: Who }>()
  return new Set(results.map((one) => one.blocked))
}
