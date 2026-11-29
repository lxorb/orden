import { Hono } from 'hono'
import {
  byteLength,
  deviceIn,
  type Env,
  fits,
  folderOfNote,
  holdsFile,
  laterOf,
  LONGEST_PATH,
  NO_SUCH_NOTE,
  NOT_A_PATH,
  type Note,
  OUT_OF_SPACE,
  pokeSpace,
  programShut,
  PROTECTED,
  readBody,
  said,
  sharesAloneAt,
  shownBy,
  type Variables,
  type Whoever,
  whoIs,
} from '../../../sync-server/src/api'
import { addNote, cleanPath, MAX_NOTE_BYTES, noteAt, NoteTaken, presentNote, reachedNote } from '../notes'
import { deviceOf } from '../sync2/device'
import { blobKey, BYTES, NO_SUCH_FILE } from '../sync2/files'
import { allows, refusal } from './space'

interface App {
  Bindings: Env
  Variables: Variables
}
const ID_LIMIT = 64
const NOT_A_FOLDER = 'this note was shared with you, not its folder'
const TAKEN = 'a note already lives there'
const MOST_NAMED = 20
async function folderOf(env: Env, noteId: string): Promise<string | null> {
  const row = await env.DB.prepare(`select ${folderOfNote('n')} as folder from notes n where n.id = ?`)
    .bind(noteId)
    .first<{ folder: string | null }>()
  return row?.folder ?? null
}
function askedPath(notePath: string, src: string): string | null {
  let read = src.trim()
  try {
    read = decodeURIComponent(read)
  } catch {
    return null
  }
  read = read.replace(/\\/g, '/')
  const parts = read.startsWith('/') ? [] : notePath.split('/').slice(0, -1)
  for (const part of read.split('/')) {
    if (!part || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (!parts.pop()) return null
  }
  return parts.length ? parts.join('/') : null
}
async function fileFor(
  env: Env,
  who: Whoever,
  found: { note: Note; only: boolean },
  src: string,
): Promise<Note | null> {
  const path = askedPath(found.note.path, src)
  if (!path) return null
  const bare = !src.includes('/')
  const { results } = await env.DB.prepare(
    `select * from notes f where f.space_id = ?1 and f.kind = 'file' and f.deleted = 0
        and (f.path = ?2 or (?3 = 1 and lower(f.name) = lower(?4)))
      order by f.path = ?2 desc, f.path limit ?5`,
  )
    .bind(found.note.space_id, path, bare ? 1 : 0, src.trim(), MOST_NAMED)
    .all<Note>()
  const shut = await programShut(env, who)
  const guest = who.kind === 'guest'
  for (const file of results) {
    if (shut?.(file.space_id, file.path)) continue
    if (!found.only) return file
    const held = await env.DB.prepare(
      `select 1 as held where ${shownBy('?1', '?2', '?5')} or ${holdsFile(guest, '?3', '?4', '?2')}`,
    )
      .bind(found.note.id, file.id, guest ? who.guest.id : who.user.email, file.space_id, whoIs(who))
      .first<{ held: number }>()
    if (held) return file
  }
  return null
}
export const sharedBelow = new Hono<App>()
sharedBelow.get('/:noteId/file', async (context) => {
  const who = context.get('who')
  const found = await reachedNote(context.env, who, context.req.param('noteId').slice(0, ID_LIMIT))
  if (!found || found.note.deleted) return context.json({ error: NO_SUCH_NOTE }, 404)
  const file = await fileFor(context.env, who, found, context.req.query('src') ?? '')
  const object = file ? await context.env.NOTES.get(blobKey(file.hash)) : null
  if (!file || !object) return context.json({ error: NO_SUCH_FILE }, 404)
  return new Response(object.body, {
    headers: {
      'content-type': BYTES,
      'content-length': String(object.size),
      'cache-control': 'private, no-cache',
      etag: `"${file.hash}"`,
      'x-content-type-options': 'nosniff',
    },
  })
})
sharedBelow.post('/:noteId/notes', async (context) => {
  const who = context.get('who')
  const found = await reachedNote(context.env, who, context.req.param('noteId').slice(0, ID_LIMIT))
  if (!found || found.note.deleted) return context.json({ error: NO_SUCH_NOTE }, 404)
  if (!allows(found.space.role, 'write')) return context.json({ error: refusal('write') }, 403)
  const folder = await folderOf(context.env, found.note.id)
  if (!folder) return context.json({ error: NOT_A_FOLDER }, 403)
  const body = await readBody(context)
  const given = body.text('path', LONGEST_PATH)
  const sent = body.text('content', MAX_NOTE_BYTES)
  if (body.problem) return context.json({ error: body.problem }, 400)
  const path = cleanPath(`${folder}${given ?? ''}`)
  if (!path?.startsWith(folder) || !sharesAloneAt(path)) return context.json({ error: NOT_A_PATH }, 400)
  const content = sent ?? ''
  const size = byteLength(content)
  if (size > MAX_NOTE_BYTES) return context.json({ error: 'that note is too large' }, 413)
  const space = found.space
  if ((await programShut(context.env, who))?.(space.id, path)) {
    return context.json({ error: PROTECTED(path) }, 403)
  }
  if (await noteAt(context.env, space.id, path)) return context.json({ error: TAKEN }, 409)
  if (!(await fits(context.env, space.user_id, size))) return context.json({ error: OUT_OF_SPACE }, 507)
  const device = await deviceOf(context)
  let note: Note
  try {
    note = await addNote(
      context.env,
      space.id,
      path,
      content,
      deviceIn(said((name) => context.req.header(name), 'device')),
      device,
      undefined,
      whoIs(who),
    )
  } catch (error) {
    if (error instanceof NoteTaken || (await noteAt(context.env, space.id, path))) {
      return context.json({ error: TAKEN }, 409)
    }
    throw error
  }
  await pokeSpace(context.env, laterOf(context), space.id, note.seq, device)
  const shown = found.note.path.slice(0, found.note.path.lastIndexOf('/') + 1)
  return context.json({ note: presentNote(note), path: note.path.slice(shown.length) }, 201)
})
