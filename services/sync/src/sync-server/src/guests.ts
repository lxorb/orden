import { answered, arrived } from './arrived'
import { pokeSpace } from './hub/poke'
import { cleanPersonName, NAME_LIMIT, newId, now, randomToken, sha256 } from './crypto'
import type { Env, Guest, User } from './types'

const GUEST_TTL = 90 * 24 * 60 * 60 * 1000
const DEVICE_LIMIT = 24
const WORDS = [
  'fox',
  'wren',
  'moth',
  'hare',
  'lark',
  'newt',
  'owl',
  'elk',
  'ibis',
  'crane',
  'vole',
  'seal',
  'stoat',
  'tern',
  'pike',
  'finch',
]
function device(given: string | null): string | null {
  const said = (given ?? '').replace(/\s+/g, ' ').trim()
  if (!said || said.length > DEVICE_LIMIT) return null
  return /^[\p{L}\p{N}][\p{L}\p{N} ]*$/u.test(said) ? said : null
}
function guestName(hint: string | null): string {
  const platform = device(hint) ?? 'Guest'
  const word = WORDS[Math.floor(Math.random() * WORDS.length)] ?? WORDS[0] ?? ''
  return `${platform} ${word}`
}
export async function newGuest(
  env: Env,
  hint: string | null,
  named: string | null,
  email: string | null,
): Promise<{ guest: Guest; token: string; arrives: D1PreparedStatement[] }> {
  const chosen = cleanPersonName(named ?? '').slice(0, NAME_LIMIT)
  const guest: Guest = {
    id: newId(),
    name: chosen || guestName(hint),
    email,
    created_at: now(),
  }
  const token = randomToken()
  const arrives = [
    env.DB.prepare('delete from guest_sessions where expires_at < ?').bind(now()),
    env.DB.prepare('insert into guests (id, name, email, created_at) values (?, ?, ?, ?)').bind(
      guest.id,
      guest.name,
      guest.email,
      guest.created_at,
    ),
    env.DB.prepare(
      'insert into guest_sessions (token_hash, guest_id, created_at, expires_at) values (?, ?, ?, ?)',
    ).bind(await sha256(token), guest.id, now(), now() + GUEST_TTL),
  ]
  return { guest, token, arrives }
}
export async function guestForToken(env: Env, token: string): Promise<Guest | null> {
  const row = await env.DB.prepare(
    `select g.id, g.name, g.email, g.created_at
       from guest_sessions s join guests g on g.id = s.guest_id
      where s.token_hash = ? and s.expires_at > ?`,
  )
    .bind(await sha256(token), now())
    .first<Guest>()
  return row ?? null
}
export async function renameGuest(env: Env, guestId: string, name: string): Promise<void> {
  await env.DB.prepare('update guests set name = ? where id = ?').bind(name, guestId).run()
}
export function presentGuest(guest: Guest) {
  return { id: guest.id, name: guest.name }
}
const OPEN_TO_GUESTS: readonly { method: string; path: RegExp }[] = [
  { method: 'GET', path: /^\/v1\/me$/ },
  { method: 'PATCH', path: /^\/v1\/me$/ },
  { method: 'GET', path: /^\/v1\/spaces$/ },
  { method: 'GET', path: /^\/v1\/shared$/ },
  { method: 'DELETE', path: /^\/v1\/shared\/[^/]+$/ },
  { method: 'GET', path: /^\/v1\/shared\/[^/]+\/tree$/ },
  { method: 'GET', path: /^\/v1\/shared\/[^/]+\/file$/ },
  { method: 'POST', path: /^\/v1\/shared\/[^/]+\/(file|notes)$/ },
  { method: 'PATCH', path: /^\/v1\/spaces\/[^/]+$/ },
  { method: 'GET', path: /^\/v1\/spaces\/[^/]+\/(changes|setup)$/ },
  { method: 'POST', path: /^\/v1\/spaces\/[^/]+\/notes$/ },
  {
    method: 'PUT',
    path: /^\/v1\/spaces\/[^/]+\/(bookmarks|icons|arranged|files|graph|excluded|archived|sort)$/,
  },
  { method: 'GET', path: /^\/v1\/notes\/[^/]+$/ },
  { method: 'PUT', path: /^\/v1\/notes\/[^/]+$/ },
  { method: 'DELETE', path: /^\/v1\/notes\/[^/]+$/ },
  { method: 'GET', path: /^\/v1\/notes\/[^/]+\/paper$/ },
  { method: 'DELETE', path: /^\/v1\/spaces\/[^/]+\/share\/me$/ },
  { method: 'GET', path: /^\/v2\/spaces\/[^/]+\/feed$/ },
  { method: 'POST', path: /^\/v2\/spaces\/[^/]+\/(prepare|ops|index|search)$/ },
  { method: 'POST', path: /^\/v2\/docs\/(pull|push|keep)$/ },
  { method: 'GET', path: /^\/v2\/files\/[^/]+\/[^/]+$/ },
  { method: 'PUT', path: /^\/v2\/files\/[^/]+\/[^/]+$/ },
  { method: 'PUT', path: /^\/v2\/blobs\/[a-fA-F0-9]+$/ },
  { method: 'POST', path: /^\/v2\/blobs\/have$/ },
  { method: 'GET', path: /^\/v2\/chats$/ },
  { method: 'POST', path: /^\/v2\/chats$/ },
  { method: 'POST', path: /^\/v2\/chats\/categories$/ },
  { method: 'PATCH', path: /^\/v2\/chats\/categories\/[^/]+$/ },
  { method: 'DELETE', path: /^\/v2\/chats\/categories\/[^/]+$/ },
  { method: 'GET', path: /^\/v2\/chats\/search$/ },
  { method: 'POST', path: /^\/v2\/chats\/search$/ },
  { method: 'GET', path: /^\/v2\/chats\/[^/]+\/(members|events|state|search|scheduled)$/ },
  { method: 'GET', path: /^\/v2\/chats\/[^/]+\/files\/[^/]+$/ },
  { method: 'POST', path: /^\/v2\/chats\/[^/]+\/(events|read|search)$/ },
  { method: 'PUT', path: /^\/v2\/chats\/[^/]+\/me$/ },
  { method: 'PATCH', path: /^\/v2\/chats\/[^/]+$/ },
  { method: 'DELETE', path: /^\/v2\/chats\/[^/]+$/ },
]
export function guestMayReach(method: string, path: string): boolean {
  return OPEN_TO_GUESTS.some((one) => one.method === method && one.path.test(path))
}
const NAMES_ITS_PERSON = [
  ['notes', 'deleted_by', 'space_id'],
  ['folders', 'deleted_by', 'space_id'],
  ['note_activity', 'by_user', 'space_id'],
  ['note_versions', 'by', 'note_id'],
] as const
function renamedTo(env: Env, guestId: string, userId: string): D1PreparedStatement[] {
  const spaces = 'select space_id from guest_members where guest_id = ?1'
  const whose = { space_id: spaces, note_id: `select id from notes where space_id in (${spaces})` }
  return NAMES_ITS_PERSON.map(([table, person, within]) =>
    env.DB.prepare(`update ${table} set ${person} = ?2 where ${person} = ?1 and ${within} in (${whose[within]})`).bind(
      guestId,
      userId,
    ),
  )
}
export async function claimGuest(env: Env, guestId: string, user: User): Promise<void> {
  const written = await env.DB.batch<{ space_id: string }>([
    env.DB.prepare(
      `insert into space_members (space_id, email, item, role, joined_at, created_at)
       select g.space_id, ?2, g.item, g.role, ?4, ?4 from guest_members g
        where g.guest_id = ?1 and g.joined_at is not null
          and not exists (select 1 from spaces where id = g.space_id and user_id = ?3)
       on conflict(space_id, email, item) do update set ${arrived('?4')}
       returning space_id`,
    ).bind(guestId, user.email, user.id, now()),
    env.DB.prepare(
      `insert into space_requests (space_id, email, item, role, created_at)
       select g.space_id, ?2, g.item, g.role, g.created_at from guest_members g
        where g.guest_id = ?1 and g.joined_at is null and g.declined_at is null
          and not exists (select 1 from spaces where id = g.space_id and user_id = ?3)
       on conflict(space_id, email, item) do nothing`,
    ).bind(guestId, user.email, user.id),
    answered(env, 'email = ?', user.email),
    env.DB.prepare(
      `update space_cursor set next = next + mine.many
         from (select space_id, count(*) as many from notes where made_by = ?1 group by space_id) as mine
        where space_cursor.space_id = mine.space_id
       returning space_id`,
    ).bind(guestId),
    env.DB.prepare(
      `update notes set made_by = ?2, seq = mine.seq
         from (select n.id, c.next - row_number() over (partition by n.space_id order by n.id) as seq
                 from notes n join space_cursor c on c.space_id = n.space_id where n.made_by = ?1) as mine
        where notes.id = mine.id`,
    ).bind(guestId, user.id),
    env.DB.prepare(
      `update or ignore space_bookmarks set holder = 'user:' || ?2 || substr(holder, length('guest:' || ?1) + 1)
        where holder in ('guest:' || ?1, 'guest:' || ?1 || '/lists') and space_id in (select space_id from space_members where email = ?3)`,
    ).bind(guestId, user.id, user.email),
    ...renamedTo(env, guestId, user.id),
    ...seatsGone(env, 'guest_id = ?1 and (joined_at is not null or declined_at is null)', guestId),
  ])
  const spaces = written.flatMap(({ results }) => results.map((one) => one.space_id))
  for (const space of new Set(spaces)) await pokeSpace(env, space, 0)
}
const guestsEnded = (ids: string): [table: string, sql: string][] => [
  [
    'space_bookmarks',
    `delete from space_bookmarks where holder in (
       select 'guest:' || guest_id || value from (${ids}), json_each('["", "/lists"]'))`,
  ],
  ['guests', `delete from guests where id in (${ids})`],
]
export const seatsEnded = (which: string): [table: string, sql: string][] => [
  ...guestsEnded(`select guest_id from guest_members seat where ${which}
    and not exists (select 1 from guest_members where guest_id = seat.guest_id and not (${which}))`),
  ['guest_members', `delete from guest_members where ${which}`],
]
export function seatsGone(env: Env, which: string, ...values: readonly string[]): D1PreparedStatement[] {
  return seatsEnded(which).map(([, sql]) => env.DB.prepare(sql).bind(...values))
}
const WAITED_FOR = 30 * 24 * 60 * 60 * 1000
export async function expireGuests(env: Env, at: number): Promise<number> {
  const ended = [
    ...seatsEnded('joined_at is null and created_at < ?1'),
    ...guestsEnded(`select id as guest_id from guests
      where created_at < ?1 and not exists (select 1 from guest_members where guest_id = guests.id)`),
  ]
  const done = await env.DB.batch(ended.map(([, sql]) => env.DB.prepare(sql).bind(at - WAITED_FOR)))
  return done.reduce((sum, one) => sum + one.meta.changes, 0)
}
