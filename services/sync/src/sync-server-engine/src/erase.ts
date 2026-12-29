import {
  basis,
  type Ended,
  type Env,
  goneMessage,
  hooks,
  type Letter,
  note,
  now,
  pokeFor,
  seatsEnded,
  sendLetter,
  type User,
  whileStands,
  withLetter,
} from '../../sync-server/src/api'
import { bound, ERASING, leaving, leftover, ROOMS_LEFT, sweepLeftovers, VERSIONS_LEFT } from './leftovers'
import { closeRooms } from './rooms'
import { handedTo, unreadUses, usedElsewhere } from './used'

const OWNED = 'select id from spaces where user_id = ?1'
const OWNED_NOTES = `select id from notes where space_id in (${OWNED})`
const OWNED_CHATS = `select id from chats where space_id in (${OWNED})`
const THEIR_TERMS = `ended_at is null and user_id <> ?1 and term <> session and term in (${OWNED_NOTES})`
const THEIR_TERMS_LIVE = `select machine, session, user_id from term_sessions where ${THEIR_TERMS}`
const THEIRS = 'user_id = ?1'
const IN_SPACES = `space_id in (${OWNED})`
const OF_NOTES = `note_id in (${OWNED_NOTES})`
const OF_CHATS = `chat_id in (${OWNED_CHATS})`
type Gone = readonly [table: string, where: string, ...left: string[]]
const MANY: readonly Gone[] = [
  ['note_versions', OF_NOTES, VERSIONS_LEFT],
  ['note_pictures', OF_NOTES],
  ['vouched_pictures', OF_NOTES],
  ['tree_ops', IN_SPACES],
  ['space_entries', IN_SPACES],
  ['web_chunks', THEIRS, leftover("'web/' || user_id || '/chunks/' || name")],
  ['pad_updates', THEIRS],
  ['time_entries', THEIRS],
  ['machine_events', 'machine in (select id from machines where user_id = ?1)'],
  ['notes', IN_SPACES, leftover("'spaces/' || space_id || '/' || id"), leftover("'crdt/' || id"), ...ROOMS_LEFT],
]
const GONE: readonly Gone[] = [
  ...MANY,
  ['note_search', IN_SPACES],
  ['blog_paths', IN_SPACES],
  ['form_answers', IN_SPACES],
  ['room_sockets', `${IN_SPACES} or who = ?1`],
  ['chat_reads', `${OF_CHATS} or who = ?1`],
  ['chat_files', OF_CHATS],
  ['chat_sockets', `${OF_CHATS} or who = ?1`],
  ['chat_categories', IN_SPACES],
  ['chats', IN_SPACES, leftover("'chats/' || id")],
  ['space_members', `${IN_SPACES} or email = ?2`],
  ['space_links', IN_SPACES],
  ['space_bookmarks', `${IN_SPACES} or holder in ('user:' || ?1, 'user:' || ?1 || '/lists')`],
  ['space_requests', `${IN_SPACES} or email = ?2`],
  ['once_shared', IN_SPACES],
  ['space_blobs', IN_SPACES],
  ['published_notes', IN_SPACES],
  ['note_activity', IN_SPACES],
  ['folders', IN_SPACES],
  ['space_cursor', IN_SPACES],
  ['space_nicks', `${THEIRS} or ${IN_SPACES}`],
  ['push_reminders', `${THEIRS} or ${IN_SPACES}`],
  [
    'limits',
    `key in (?1, ?2) or key in (${OWNED})
       or (instr(key, ':') > 0 and substr(key, 1, instr(key, ':') - 1) in (${OWNED}))
       or (instr(key, ':') > 0 and substr(key, 1, instr(key, ':') - 1) = ?1)`,
  ],
  [
    'cached',
    `key = ?1 or value = ?1 or value like ?1 || ':%' or case when scope = 'letter' then value ->> 'to' = ?2 end`,
  ],
  ['unused_blobs', THEIRS],
  ['blobs', THEIRS, leftover("'blobs/' || hash")],
  ['sessions', THEIRS],
  ['user_addresses', THEIRS],
  [
    'feedback_images',
    'feedback_id in (select id from feedback where user_id = ?1)',
    leftover("'feedback/' || feedback_id || '/' || name"),
  ],
  ['feedback', `${THEIRS} and issue_number is not null`, leftover("'issues/' || issue_number")],
  ['feedback', THEIRS],
  ['mcp_tokens', THEIRS],
  ['site_icons', THEIRS],
  ['app_catalogues', THEIRS],
  ['oauth_codes', THEIRS],
  ['oauth_grants', THEIRS],
  ['login_codes', 'email = ?2'],
  ['mailed', 'email = ?2'],
  ['mailed_days', 'email = ?2'],
  ['web_keys', THEIRS],
  ['web_states', THEIRS, leftover("'web/' || user_id || '/' || key")],
  ['devices', THEIRS],
  ['ai_vaults', THEIRS],
  ['ai_devices', THEIRS],
  ['ai_accounts', THEIRS],
  ['push_targets', THEIRS],
  ['chat_blocks', `${THEIRS} or blocked = 'user:' || ?1`],
  ['chat_reminders', THEIRS],
  ['time_cursor', THEIRS],
  ['inbox_items', THEIRS],
  ['inbox_cursor', THEIRS],
  ['term_sessions', THEIRS],
  ['machine_usage', THEIRS],
  ['machines', THEIRS, leftover("'machines/' || id")],
  ['presence', THEIRS],
  ['sync_flips', THEIRS],
  ['spaces', THEIRS],
  ['users', 'id = ?1', leftover("'hubs/' || id")],
]
const UNNAMED: readonly (readonly [table: string, sql: string])[] = [
  ['chats', "update chats set last_by = null where last_by = 'user:' || ?1"],
  ['note_activity', 'update note_activity set by_user = null where by_user = ?1'],
  ['guests', 'update guests set email = null where email = ?2'],
  ['notes', 'update notes set made_by = null, maker_guessed = 0 where made_by = ?1 and maker_guessed = 1'],
  ['chat_reports', "update chat_reports set reporter = '' where reporter = ?1"],
]
export function erased(): readonly (readonly [table: string, sql: string])[] {
  return [
    ...seatsEnded(IN_SPACES),
    ...hooks().pass.erased,
    ...GONE.flatMap(([table, where, ...left]) => leaving(table, where, left).map((sql) => [table, sql] as const)),
    ...UNNAMED,
  ]
}
const ROWS_AT_ONCE = 1000
const NOTES_AT_ONCE = 500
const ACCOUNTS_AT_ONCE = 5
async function drained(env: Env, values: readonly unknown[], [table, where, ...left]: Gone) {
  const most = table === 'notes' ? NOTES_AT_ONCE : ROWS_AT_ONCE
  const some = `rowid in (select rowid from ${table} where ${where} order by rowid limit ${String(most)})`
  for (;;) {
    const results = await env.DB.batch(leaving(table, some, left).map((sql) => bound(env, sql, values)))
    if ((results.at(-1)?.meta.changes ?? 0) < most) return
  }
}
export const NOT_ERASING = `not exists (select 1 from leftovers where what = '${ERASING}' || users.id)`
export async function finishErasing(env: Env, at = now()): Promise<void> {
  await env.DB.prepare(
    `delete from leftovers where what like '${ERASING}%' and exists
       (select 1 from users where '${ERASING}' || id = what and (delete_after is null or delete_after > ?))`,
  )
    .bind(at)
    .run()
  const { results } = await env.DB.prepare('select what from leftovers where what like ? order by since, what limit ?')
    .bind(`${ERASING}%`, ACCOUNTS_AT_ONCE)
    .all<{ what: string }>()
  for (const { what } of results) {
    try {
      const user = await env.DB.prepare('select * from users where id = ?')
        .bind(what.slice(ERASING.length))
        .first<User>()
      if (user) await eraseAccount(env, user, at)
      else await env.DB.prepare('delete from leftovers where what = ?').bind(what).run()
    } catch (error) {
      note('erase', error, null)
      await env.DB.prepare('update leftovers set since = ? where what = ?').bind(now(), what).run()
    }
  }
}
export async function eraseAccount(env: Env, user: User, due = now()): Promise<void> {
  const at = now()
  const values = [user.id, user.email, at]
  const { results: open } = await env.DB.prepare(
    `select note_id, who from room_sockets
      where space_id in (${OWNED}) or who = ?1`,
  )
    .bind(user.id)
    .all<{ note_id: string; who: string }>()
  const { results: chatting } = await env.DB.prepare(
    `select chat_id, who from chat_sockets where chat_id in (${OWNED_CHATS}) or who = ?1`,
  )
    .bind(user.id)
    .all<{ chat_id: string; who: string }>()
  const { results: ending } = await bound(env, THEIR_TERMS_LIVE, values).all<Ended>()
  const { results: owned } = await bound(env, OWNED, values).all<{ id: string }>()
  const pokes = await Promise.all(owned.map(({ id }) => pokeFor(env, id, 0)))
  const handed = await handedOn(env, user, at)
  const claimed = await whileStands(
    env,
    [basis('exists (select 1 from users where id = ? and delete_after <= ?)', user.id, due)],
    [
      bound(env, `insert or ignore into leftovers (what, since) values ('${ERASING}' || ?1, ?3)`, values),
      bound(env, 'delete from sessions where user_id = ?1', values),
      bound(env, `update term_sessions set ended_at = ?3 where ${THEIR_TERMS}`, values),
    ],
  )
  if (!claimed) return
  for (const each of MANY) await drained(env, values, each)
  const receipt: Letter = { key: `gone/${user.id}`, to: user.email, message: goneMessage(), about: ['nothing', ''] }
  await env.DB.batch([
    ...handed,
    ...erased().map(([, sql]) => bound(env, sql, values)),
    ...withLetter(env, bound(env, `delete from leftovers where what = '${ERASING}' || ?1`, values), receipt),
  ])
  try {
    await Promise.all(pokes.map((tell) => tell()))
    await closeRooms(env, open)
    await hooks().chats.closeChats(env, chatting)
    await hooks().machines.tellEnded(env, ending, null)
    await sweepLeftovers(env)
  } catch (error) {
    note('erase', error, null)
  }
  await sendLetter(env, receipt)
}
async function handedOn(env: Env, user: User, at: number): Promise<D1PreparedStatement[]> {
  const { results: held } = await env.DB.prepare(
    `select hash, type,
            not exists (select 1 from blobs o where o.hash = b.hash and o.user_id <> ?1) as alone
       from blobs b where user_id = ?1`,
  )
    .bind(user.id)
    .all<{ hash: string; type: string; alone: number }>()
  if (!held.length) return []
  const mine = new Set(held.map((one) => one.hash))
  const pictures = new Set(held.filter((one) => one.alone && one.type.startsWith('image/')).map((one) => one.hash))
  const owed = await usedElsewhere(env, user.id, mine)
  await unreadUses(env, user, pictures, owed)
  return handedTo(env, user.id, owed, at)
}
