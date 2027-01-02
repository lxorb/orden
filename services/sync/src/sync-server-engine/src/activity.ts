import { Hono } from 'hono'
import {
  type App,
  chunks,
  deviceIn,
  type Env,
  NO_SUCH_NOTE,
  newId,
  now,
  objectBody,
  objectIn,
  TOO_MANY_CHANGES,
  versionPerson,
  whoIs,
  within,
} from '../../sync-server/src/api'
import { avatarIn } from './people/avatar'
import { reachedNote } from './notes'
import { allows, refusal } from './spaces/space'
import { CONNECTOR, isProgram } from './sync2/device'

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
const MARK_EVERY = 60 * 1000
const marked = (env: Env, space: string, note: string, by: string, agent: string) =>
  env.DB.prepare(
    `insert into note_activity (id, space_id, note_id, kind, by_user, at, detail)
     select ?1, ?2, ?3, 'ai', ?4, ?5, ?6
      where not exists (select 1 from note_activity
                         where note_id = ?3 and kind = 'ai' and by_user = ?4 and detail = ?6 and at > ?5 - ${MARK_EVERY})`,
  ).bind(newId(), space, note, by, now(), JSON.stringify({ agent }))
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
  ai?: string
}
interface Row {
  at: number
  kind: string
  user_id: string | null
  name: string | null
  avatar: string | null
  detail: string | null
}
interface Mark {
  at: number
  detail: string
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
      if (one.ai) last.ai ??= one.ai
      continue
    }
    out.push(one.kind === 'edited' ? { ...one, since: one.at, changes: 1 } : one)
  }
  return out
}
function withOwnMarks(edits: readonly NoteEvent[], marks: readonly Mark[], asker: string) {
  const own = edits.filter((one) => one.by?.id === asker)
  for (const { at, detail } of marks) {
    const far = (one: NoteEvent) => Math.abs(one.at - at)
    const nearest = own.reduce<NoteEvent | null>((best, one) => (best && far(best) <= far(one) ? best : one), null)
    const agent = textIn(objectIn(detail)?.agent)
    if (nearest && agent && far(nearest) < FOLDS) nearest.ai = agent
  }
}
async function activityOf(env: Env, noteId: string, asker: string, before: number, limit: number) {
  const [kept, versions, first, marks] = await Promise.all([
    env.DB.prepare(
      `select a.at, a.kind, coalesce(u.id, g.id) as user_id, coalesce(u.name, g.name) as name, u.avatar, a.detail
         from note_activity a left join users u on u.id = a.by_user left join guests g on g.id = a.by_user
        where a.note_id = ? and a.at < ? and a.kind <> 'ai' order by a.at desc limit ?`,
    )
      .bind(noteId, before, limit + 1)
      .all<Row>(),
    env.DB.prepare(
      `select v.at, 'edited' as kind, coalesce(u.id, g.id) as user_id, coalesce(u.name, g.name) as name, u.avatar,
              null as detail, v.device
         from (select v.at, v.device, ${versionPerson('v')} as person from note_versions v
                where v.note_id = ? and v.at < ? order by v.at desc limit ?) v
         left join users u on u.id = v.person
         left join guests g on g.id = v.person
        order by v.at desc`,
    )
      .bind(noteId, before, VERSIONS_READ)
      .all<Row & { device: string | null }>(),
    env.DB.prepare('select min(at) as at from note_versions where note_id = ?')
      .bind(noteId)
      .first<{ at: number | null }>(),
    env.DB.prepare(
      `select at, detail from note_activity
        where note_id = ? and at < ? and kind = 'ai' and by_user = ? order by at desc limit ?`,
    )
      .bind(noteId, before, asker, VERSIONS_READ)
      .all<Mark>(),
  ])
  const edits = versions.results.map((row): NoteEvent => ({
    ...eventOf(row),
    kind: row.at === first?.at ? 'created' : 'edited',
    version: row.at,
    ...(row.user_id === asker && isProgram(row.device) ? { ai: CONNECTOR } : {}),
  }))
  withOwnMarks(edits, marks.results, asker)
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
  return context.json(await activityOf(context.env, found.note.id, whoIs(context.get('who')), before, limit))
})
activity.post('/notes/:id/activity', async (context) => {
  const found = await reachedNote(context.env, context.get('who'), context.req.param('id'))
  if (!found) return context.json({ error: NO_SUCH_NOTE }, 404)
  if (!allows(found.space.role, 'write')) return context.json({ error: refusal('write') }, 403)
  const by = whoIs(context.get('who'))
  if (!(await within(context.env, 'tree-ops', by))) return context.json({ error: TOO_MANY_CHANGES }, 429)
  const body = await objectBody(context)
  const kind = body?.kind
  const { space_id: space, id: note } = found.note
  if (kind === 'ai') {
    const agent = deviceIn(textIn(body?.agent)?.slice(0, 200))
    if (!agent) return context.json({ error: 'say which agent' }, 400)
    await marked(context.env, space, note, by, agent).run()
    return context.json({ ok: true })
  }
  if (typeof kind !== 'string' || !SAID_BY_THE_APP.has(kind as Told)) {
    return context.json({ error: 'say locked or unlocked' }, 400)
  }
  await context.env.DB.batch(told(context.env, [{ space, note, kind: kind as Told, by }]))
  return context.json({ ok: true })
})
