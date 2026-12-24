import { type Context, Hono } from 'hono'
import { isCanvasTarget, isChatTarget, isPagesTarget } from '@orden/markdown/links'
import {
  type Camera,
  cameraIn,
  cameraOf,
  type App,
  type Env,
  hooks,
  isObject,
  NO_SUCH_NOTE,
  type Note,
  now,
  objectBody,
  objectIn,
  sharesAloneAt,
  shutFor,
  siteOrigin,
  type Whoever,
  whoIs,
} from '../../../sync-server/src/api'
import { telling } from '../activity'
import { readNames } from '../site/fill'
import { NOT_ALONE } from './share'
import { atLeast, manages, spaceOf } from './space'

export const sharesAlone = (path: string): boolean => sharesAloneAt(path) && !isChatTarget(path)
interface PublishedOptions {
  byline: boolean
  indexed: boolean
}
const ROW = 'slug, options, published_at as publishedAt, updated_at as updatedAt'
interface Row {
  slug: string
  options: string
  publishedAt: number
  updatedAt: number
}
const LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789'
const STEM_LIMIT = 60
function optionsOf(raw: string | null | undefined): PublishedOptions {
  const held = objectIn(raw) ?? {}
  return { byline: held.byline !== false, indexed: held.indexed === true }
}
function stemOf(path: string): string {
  const name = path.split('/').pop() ?? path
  const stem = name
    .replace(/\.[^.]+$/, '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, STEM_LIMIT)
    .replace(/-+$/, '')
  return stem || 'note'
}
function tail(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return [...bytes].map((byte) => LETTERS[byte % LETTERS.length]).join('')
}
export function slugFor(path: string): string {
  return `${stemOf(path)}-${tail()}`
}
function publishedUrl(env: Env, slug: string): string {
  return `${siteOrigin(env).replace(/\/+$/, '')}/p/${slug}`
}
function presented(env: Env, row: Row | null) {
  if (!row) return { published: null }
  return {
    published: {
      ...row,
      url: publishedUrl(env, row.slug),
      options: optionsOf(row.options),
      camera: cameraOf(objectIn(row.options)?.camera),
    },
  }
}
function publishedRow(env: Env, spaceId: string, noteId: string): Promise<Row | null> {
  return env.DB.prepare(`select ${ROW} from published_notes where note_id = ? and space_id = ?`)
    .bind(noteId, spaceId)
    .first<Row>()
}
async function noteIn(env: Env, spaceId: string, noteId: string) {
  return await env.DB.prepare('select * from notes where id = ? and space_id = ? and deleted = 0')
    .bind(noteId, spaceId)
    .first<Note>()
}
function asked(value: unknown, held: PublishedOptions): PublishedOptions | null {
  if (value === undefined) return held
  if (!isObject(value)) return null
  const byline = value.byline ?? held.byline
  const indexed = value.indexed ?? held.indexed
  if (typeof byline !== 'boolean' || typeof indexed !== 'boolean') return null
  return { byline, indexed }
}
const KEPT_UNPUBLISHED = 'Protected notes are not published.'
async function keptBack(env: Env, spaceId: string, owner: string, who: Whoever, path: string): Promise<boolean> {
  const users = new Set([owner, ...(who.kind === 'user' ? [who.user.id] : [])])
  for (const one of users) if ((await shutFor(env, one))(spaceId, path)) return true
  return false
}
const CAMERA = 'camera is x, y and scale, numbers, with width and height if given'
function viewOf(path: string, sent: unknown, held: Camera | null): Camera | null | undefined {
  if (!isCanvasTarget(path) && !isPagesTarget(path)) return null
  if (sent === undefined) return held
  if (sent === null) return null
  return cameraOf(sent) ?? undefined
}
export const published = new Hono<App>()
published.get('/:id/publish/:note', atLeast('read'), async (context) => {
  const space = spaceOf(context)
  const note = await noteIn(context.env, space.id, context.req.param('note'))
  if (!note) return context.json({ error: NO_SUCH_NOTE }, 404)
  return context.json(presented(context.env, await publishedRow(context.env, space.id, note.id)))
})
published.get('/:id/publish/:note/preview', manages(), async (context) => {
  const space = spaceOf(context)
  const note = await noteIn(context.env, space.id, context.req.param('note'))
  if (!note) return context.json({ error: NO_SUCH_NOTE }, 404)
  if (!sharesAlone(note.path)) return context.json({ error: NOT_ALONE }, 422)
  if (await keptBack(context.env, space.id, space.user_id, context.get('who'), note.path)) {
    return context.json({ error: KEPT_UNPUBLISHED }, 422)
  }
  const held = await publishedRow(context.env, space.id, note.id)
  const options = optionsOf(held?.options)
  const byline = context.req.query('byline')
  const indexed = context.req.query('indexed')
  if (byline !== undefined) options.byline = byline !== '0'
  if (indexed !== undefined) options.indexed = indexed === '1'
  const theme = context.req.query('theme') === 'dark' ? 'dark' : 'light'
  const origin = siteOrigin(context.env).replace(/\/+$/, '')
  const camera = cameraIn(context.req.query('camera')) ?? cameraOf(objectIn(held?.options)?.camera)
  await readNames(context.env, note)
  return await hooks().blog.previewPublished(context.env, space.id, note.id, { ...options, camera }, theme, origin)
})
published.put('/:id/publish/:note', manages(), async (context) => {
  const space = spaceOf(context)
  const note = await noteIn(context.env, space.id, context.req.param('note'))
  if (!note) return context.json({ error: NO_SUCH_NOTE }, 404)
  if (!sharesAlone(note.path)) return context.json({ error: NOT_ALONE }, 422)
  if (await keptBack(context.env, space.id, space.user_id, context.get('who'), note.path)) {
    return context.json({ error: KEPT_UNPUBLISHED }, 422)
  }
  const body = (await objectBody(context)) ?? {}
  const held = await publishedRow(context.env, space.id, note.id)
  const options = asked(body.options, held ? optionsOf(held.options) : optionsOf(null))
  if (!options) return context.json({ error: 'options are byline and indexed, each true or false' }, 400)
  const camera = viewOf(note.path, body.camera, cameraOf(objectIn(held?.options)?.camera))
  if (camera === undefined) return context.json({ error: CAMERA }, 400)
  const kept = JSON.stringify(camera ? { ...options, camera } : options)
  const slug = slugFor(note.path)
  await readNames(context.env, note)
  const write = context.env.DB.prepare(
    `insert into published_notes (note_id, space_id, slug, options, published_at, updated_at)
     values (?1, ?2, ?3, ?4, ?5, ?5)
     on conflict(note_id) do update set options = excluded.options, updated_at = excluded.updated_at
      where published_notes.space_id = excluded.space_id
     on conflict(slug) do nothing
     returning ${ROW}`,
  ).bind(note.id, space.id, slug, kept, now())
  const row = await withLine(context, note.id, 'published', write)
  if (!row) return context.json({ error: 'no free address for this page, try again' }, 503)
  return context.json(presented(context.env, row))
})
async function withLine(
  context: Context<App>,
  note: string,
  kind: 'published' | 'unpublished',
  write: D1PreparedStatement,
): Promise<Row | undefined> {
  const space = spaceOf(context).id
  const isOut = 'exists (select 1 from published_notes where note_id = ?2 and space_id = ?3)'
  const line = { space, note, kind, by: whoIs(context.get('who')) }
  const { ahead, behind } = telling(context.env, [line], kind === 'published' ? isOut : `not ${isOut}`, note, space)
  const done = await context.env.DB.batch<Row>([...ahead, write, ...behind])
  return done[ahead.length]?.results[0]
}
published.delete('/:id/publish/:note', manages(), async (context) => {
  const space = spaceOf(context)
  const noteId = context.req.param('note')
  const gone = context.env.DB.prepare('delete from published_notes where note_id = ? and space_id = ?')
  await withLine(context, noteId, 'unpublished', gone.bind(noteId, space.id))
  return context.json({ ok: true })
})
