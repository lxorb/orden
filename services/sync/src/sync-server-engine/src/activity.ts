import { Hono } from 'hono'
import {
  type App,
  chunks,
  type Env,
  NO_SUCH_NOTE,
  newId,
  now,
  objectBody,
  objectIn,
  versionPerson,
  whoIs,
} from '../../sync-server/src/api'
import { avatarIn } from './people/avatar'
import { reachedNote } from './notes'
import { allows, refusal } from './spaces/space'

type Kept = 'renamed' | 'locked' | 'unlocked' | 'archived' | 'unarchived' | 'shared' | 'unshared'
type Told = Kept | 'published' | 'unpublished' | 'restored'
type Kind = Told | 'created' | 'edited'
export interface Done {
  space: string
  note: string
  kind: Told
  by: string | null
  detail?: { from?: string; to?: string; role?: 'read' | 'write' }
}
const SAID_BY_THE_APP = new Set<Told>(['locked', 'unlocked'])
const FOLDS = 30 * 60 * 1000
const MOST = 200
const SHOWN = 50
const VERSIONS_READ = 1000
const FIELDS = ['id', 'space', 'note', 'kind', 'by', 'at', 'detail'].map((one) => `json_extract(value, '$.${one}')`)
const LINES = `insert into note_activity (id, space_id, note_id, kind, by_user, at, detail)
               select ${FIELDS.join(', ')} from json_each(?1)`
function rowsOf(done: readonly Done[]): string[] {
  const at = now()
  return chunks(
    done.map((one) => ({ detail: {}, ...one, id: newId(), at })),
    500,
  ).map((some) => JSON.stringify(some))
}
export const told = (env: Env, done: readonly Done[]): D1PreparedStatement[] =>
  rowsOf(done).map((rows) => env.DB.prepare(LINES).bind(rows))
export const toldAfter = (env: Env, done: readonly Done[]): D1PreparedStatement[] =>
  rowsOf(done).map((rows) => env.DB.prepare(`${LINES} where changes() > 0`).bind(rows))
export interface Telling {
  ahead: readonly D1PreparedStatement[]
  behind: readonly D1PreparedStatement[]
}
export const UNTOLD: Telling = { ahead: [], behind: [] }
export function telling(env: Env, done: readonly Done[], came: string, ...bound: readonly string[]): Telling {
  const rows = rowsOf(done)
  const each = (sql: string) => rows.map((some) => env.DB.prepare(sql).bind(some, ...bound))
  return {
    ahead: each(`${LINES} where not ${came}`),
    behind: each(
      `delete from note_activity
        where id in (select json_extract(value, '$.id') from json_each(?1)) and not ${came}`,
    ),
  }
}
interface Person {
  id: string
  name: string
  avatar: ReturnType<typeof avatarIn>
}
export interface NoteEvent {
  at: number
  kind: Kind
  by: Person | null
  version?: number
  since?: number
  changes?: number
  from?: string
  to?: string
  role?: 'read' | 'write'
}
interface Row {
  at: number
  kind: string
  user_id: string | null
  name: string | null
  avatar: string | null
  detail: string | null
}
function personOf(row: Row): Person | null {
  return row.user_id ? { id: row.user_id, name: row.name ?? '', avatar: avatarIn(row.avatar) } : null
}
function textIn(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}
function eventOf(row: Row): NoteEvent {
  const detail = objectIn(row.detail) ?? {}
  const role = detail.role === 'read' || detail.role === 'write' ? detail.role : undefined
  const from = textIn(detail.from)
  const to = textIn(detail.to)
  return {
    at: row.at,
    kind: row.kind as Kind,
    by: personOf(row),
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
    ...(role === undefined ? {} : { role }),
  }
}
export function folded(events: readonly NoteEvent[]): NoteEvent[] {
  const out: NoteEvent[] = []
  for (const one of events) {
    const last = out.at(-1)
    if (
      one.kind === 'edited' &&
      last?.kind === 'edited' &&
      (last.by?.id ?? null) === (one.by?.id ?? null) &&
      (last.since ?? last.at) - one.at < FOLDS
    ) {
      last.since = one.at
      last.changes = (last.changes ?? 1) + 1
      continue
    }
    out.push(one.kind === 'edited' ? { ...one, since: one.at, changes: 1 } : one)
  }
  return out
}
async function activityOf(env: Env, noteId: string, before: number, limit: number) {
  const [kept, versions, first] = await Promise.all([
    env.DB.prepare(
      `select a.at, a.kind, coalesce(u.id, g.id) as user_id, coalesce(u.name, g.name) as name, u.avatar, a.detail
         from note_activity a left join users u on u.id = a.by_user left join guests g on g.id = a.by_user
        where a.note_id = ? and a.at < ? order by a.at desc limit ?`,
    )
      .bind(noteId, before, limit + 1)
      .all<Row>(),
    env.DB.prepare(
      `select v.at, 'edited' as kind, coalesce(u.id, g.id) as user_id, coalesce(u.name, g.name) as name, u.avatar,
              null as detail
         from (select v.at, ${versionPerson('v')} as person from note_versions v
                where v.note_id = ? and v.at < ? order by v.at desc limit ?) v
         left join users u on u.id = v.person
         left join guests g on g.id = v.person
        order by v.at desc`,
    )
      .bind(noteId, before, VERSIONS_READ)
      .all<Row>(),
    env.DB.prepare('select min(at) as at from note_versions where note_id = ?')
      .bind(noteId)
      .first<{ at: number | null }>(),
  ])
  const edits = versions.results.map((row) => ({
    ...eventOf(row),
    kind: row.at === first?.at ? ('created' as const) : ('edited' as const),
    version: row.at,
  }))
  const all = [...kept.results.map(eventOf), ...edits].sort((one, other) => other.at - one.at)
  const shown = folded(all)
  return { events: shown.slice(0, limit), more: shown.length > limit }
}
function count(value: string | undefined, fallback: number, most: number): number {
  const asked = Math.floor(Number(value))
  return Number.isFinite(asked) && asked >= 1 ? Math.min(asked, most) : fallback
}
export const activity = new Hono<App>()
activity.get('/notes/:id/activity', async (context) => {
  const found = await reachedNote(context.env, context.get('who'), context.req.param('id'))
  if (!found) return context.json({ error: NO_SUCH_NOTE }, 404)
  const asked = Math.floor(Number(context.req.query('before')))
  const before = Number.isFinite(asked) && asked > 0 ? asked : Number.MAX_SAFE_INTEGER
  const limit = count(context.req.query('limit'), SHOWN, MOST)
  return context.json(await activityOf(context.env, found.note.id, before, limit))
})
activity.post('/notes/:id/activity', async (context) => {
  const found = await reachedNote(context.env, context.get('who'), context.req.param('id'))
  if (!found) return context.json({ error: NO_SUCH_NOTE }, 404)
  if (!allows(found.space.role, 'write')) return context.json({ error: refusal('write') }, 403)
  const body = await objectBody(context)
  const kind = body?.kind
  if (typeof kind !== 'string' || !SAID_BY_THE_APP.has(kind as Told)) {
    return context.json({ error: 'say locked or unlocked' }, 400)
  }
  const said = { space: found.note.space_id, note: found.note.id, kind: kind as Told, by: whoIs(context.get('who')) }
  await context.env.DB.batch(told(context.env, [said]))
  return context.json({ ok: true })
})
