import { among, chunks, type Env, eraseHubs, forgetBodies, hooks, note, now } from '../../sync-server/src/api'
import { eraseRooms } from './rooms'

const PER_DELETE = 1000
const OBJECTS_AT_ONCE = 2 * PER_DELETE
const ROOMS_AT_ONCE = 200
const ROOM = 'rooms/'
const BODY = 'versions/'
const WORDS = 'words/'
export const ISSUES = 'issues/'
export const ERASING = 'accounts/'
const WORDS_AT_ONCE = 100
type Eraser = (env: Env, ids: string[]) => Promise<string[]>
const farErasers = (): Record<string, Eraser> => ({
  [ROOM]: eraseRooms,
  'hubs/': eraseHubs,
  'machines/': (env, ids) => hooks().machines.eraseMachines(env, ids),
  'chats/': (env, ids) => hooks().chats.eraseChats(env, ids),
  [ISSUES]: async (env, ids) => (await hooks().feedback.withdrawIssues(env, ids.map(Number))).map(String),
})
async function eraseBodies(env: Env, hashes: string[]): Promise<string[]> {
  await forgetBodies(env, hashes)
  return hashes
}
export const leftover = (what: string): string => `leftovers (what, since) select ${what}`
export const VERSIONS_LEFT = leftover(`'${BODY}' || hash`)
export const ROOMS_LEFT = [leftover(`'${ROOM}' || id`), 'retired_notes (id, since) select id'] as const
export const leaving = (table: string, where: string, left: readonly string[], at = '?3'): string[] => [
  ...left.map((what) => `insert or ignore into ${what}, ${at} from ${table} where ${where}`),
  `delete from ${table} where ${where}`,
]
export function bound(env: Env, sql: string, values: readonly unknown[]): D1PreparedStatement {
  const most = [...sql.matchAll(/\?(\d+)/g)].map((one) => Number(one[1])).reduce((high, one) => Math.max(high, one), 0)
  return env.DB.prepare(sql).bind(...values.slice(0, most))
}
export function wordsLeftover(noteId: string): string {
  return WORDS + noteId
}
async function sweepWords(env: Env): Promise<number> {
  const { results } = await env.DB.prepare('select what from leftovers where what like ? order by since, what limit ?')
    .bind(`${WORDS}%`, WORDS_AT_ONCE)
    .all<{ what: string }>()
  if (!results.length) return 0
  const names = results.map((one) => one.what)
  const ids = names.map((one) => one.slice(WORDS.length))
  try {
    await env.DB.batch([
      env.DB.prepare('delete from note_search where note_id in (select value from json_each(?))').bind(
        JSON.stringify(ids),
      ),
      env.DB.prepare('delete from leftovers where what in (select value from json_each(?))').bind(
        JSON.stringify(names),
      ),
    ])
  } catch (error) {
    note('leftovers words', error, null)
    return 0
  }
  return names.length
}
async function oldest(
  env: Env,
  at: number,
  like: 'exists' | 'not exists',
  prefixes: string[],
  most: number,
): Promise<string[]> {
  const rows = await among<{ what: string }>(
    env,
    prefixes,
    `select what from leftovers
      where since <= ?3 and ${like} (select 1 from json_each(?1) where what like value || '%')
      order by since, what limit ?2`,
    most,
    at,
  )
  return rows.map((one) => one.what)
}
export async function sweepLeftovers(env: Env, at = now()): Promise<number> {
  const words = await sweepWords(env)
  const erasers = farErasers()
  const far = Object.keys(erasers)
  const names = [
    ...(await oldest(env, at, 'not exists', [...far, WORDS, ERASING], OBJECTS_AT_ONCE)),
    ...(await oldest(env, at, 'exists', far, ROOMS_AT_ONCE)),
  ]
  if (!names.length) return words
  const settled = await stillNamed(env, names)
  let objects = names.filter((one) => !settled.has(one))
  for (const [prefix, erase] of Object.entries({ ...erasers, [BODY]: eraseBodies })) {
    const ids = objects.filter((one) => one.startsWith(prefix)).map((one) => one.slice(prefix.length))
    objects = objects.filter((one) => !one.startsWith(prefix))
    for (const id of await erase(env, ids)) settled.add(prefix + id)
  }
  for (const piece of chunks(objects, PER_DELETE)) {
    await env.NOTES.delete(piece)
    for (const one of piece) settled.add(one)
  }
  const done = names.filter((one) => settled.has(one))
  const settling = [
    'delete from leftovers where what in (select value from json_each(?1))',
    `delete from retired_notes
      where id in (select substr(value, ${ROOM.length + 1}) from json_each(?1) where value like '${ROOM}%')
        and not exists (select 1 from leftovers
                         where what in ('rooms/' || retired_notes.id, 'crdt/' || retired_notes.id)
                            or what like 'spaces/%/' || retired_notes.id)`,
  ].map((sql) => env.DB.prepare(sql).bind(JSON.stringify(done)))
  const waits = env.DB.prepare('update leftovers set since = ?2 where what in (select value from json_each(?1))')
  await env.DB.batch([...settling, waits.bind(JSON.stringify(names.filter((one) => !settled.has(one))), at)])
  return done.length
}
const HELD_NOTE = 'select id as one from notes where not (deleted = 1 and deleted_at is null) and id in'
const NAMED_BY: Record<string, string> = {
  spaces: HELD_NOTE,
  rooms: HELD_NOTE,
  crdt: HELD_NOTE,
  blobs: 'select distinct hash as one from blobs where hash in',
  chats: 'select id as one from chats where id in',
  pass: `select item_id || '/' || file_id || '/' || part as one from pass_file_parts
          where item_id || '/' || file_id || '/' || part in`,
}
function keyOf(name: string): string {
  const parts = name.split('/')
  return parts[0] === 'pass' ? parts.slice(2).join('/') : (parts.at(-1) ?? '')
}
async function stillNamed(env: Env, names: readonly string[]): Promise<Set<string>> {
  const named = new Set<string>()
  for (const question of new Set(Object.values(NAMED_BY))) {
    const asked = names.filter((one) => NAMED_BY[one.split('/')[0] ?? ''] === question)
    const rows = await among<{ one: string }>(env, asked.map(keyOf), `${question} (select value from json_each(?1))`)
    const held = new Set(rows.map((row) => row.one))
    for (const name of asked) if (held.has(keyOf(name))) named.add(name)
  }
  return named
}
