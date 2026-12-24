import { LONGEST_PATH } from '@orden/markdown/paths'
import { decodeTarget } from '@orden/markdown/links'
import { nameKey } from '@orden/sync-core'
import { Hono } from 'hono'
import {
  type App,
  byteLength,
  type Env,
  fits,
  folderOf,
  headsFolder,
  holdsFile,
  holdsFolder,
  laterOf,
  NO_SUCH_NOTE,
  NOT_A_PATH,
  type Note,
  OUT_OF_SPACE,
  pokeSpace,
  programShut,
  PROTECTED,
  readBody,
  sharesAloneAt,
  shownBy,
  type Whoever,
  whoIs,
} from '../../../sync-server/src/api'
import { addNote, cleanPath, MAX_NOTE_BYTES, noteAt, NoteTaken, presentNote, reachedNote } from '../notes'
import { deviceOf } from '../sync2/device'
import { fileAnswer } from '../sync2/file-answer'
import { NO_SUCH_FILE } from '../sync2/files'
import { allows, holdsWhole, refusal, type Standing } from './space'

const ID_LIMIT = 64
const NOT_A_FOLDER = 'this note was shared with you, not its folder'
const TAKEN = 'a note already lives there'
const MOST_NAMED = 20
const MOST_ALIKE = 500
export async function opensFolder(
  env: Env,
  who: Whoever,
  found: Standing & { note: Note },
  role: 'write' | 'read',
): Promise<boolean> {
  if (holdsWhole(found, role)) return true
  const guest = who.kind === 'guest'
  const held = await env.DB.prepare(`select ${holdsFolder(guest, '?1', '?2', '?3', role)} as held`)
    .bind(guest ? who.guest.id : who.user.email, found.note.space_id, found.note.id)
    .first<{ held: number }>()
  return held?.held === 1
}
async function folderHeadedBy(env: Env, noteId: string): Promise<string | null> {
  const row = await env.DB.prepare(
    `select ${folderOf('n')} as folder from notes n where n.id = ? and ${headsFolder('n')}`,
  )
    .bind(noteId)
    .first<{ folder: string }>()
  return row?.folder ?? null
}
function askedPath(notePath: string, name: string): string | null {
  const parts = name.startsWith('/') ? [] : notePath.split('/').slice(0, -1)
  for (const part of name.split('/')) {
    if (!part || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (!parts.pop()) return null
  }
  return parts.length ? parts.join('/') : null
}
async function fileFor(
  env: Env,
  who: Whoever,
  found: Standing & { note: Note },
  src: string,
  plain: boolean,
): Promise<Note | null> {
  const space = found.note.space_id
  const shut = await programShut(env, who)
  const guest = who.kind === 'guest'
  const opens = async (file: Note): Promise<boolean> => {
    if (shut?.(file.space_id, file.path)) return false
    if (holdsWhole(found, 'read')) return true
    const held = await env.DB.prepare(
      `select 1 as held where ${shownBy('?1', '?2', '?5')} or ${holdsFile(guest, '?3', '?4', '?2')}`,
    )
      .bind(found.note.id, file.id, guest ? who.guest.id : who.user.email, file.space_id, whoIs(who))
      .first<{ held: number }>()
    return held !== null
  }
  const said = src.trim()
  const read = decodeTarget(said)
  const names = new Set((plain ? [said, read] : [read, said]).map((one) => one.replace(/\\/g, '/')))
  for (const name of names) {
    const path = askedPath(found.note.path, name)
    if (!path) continue
    const there = await env.DB.prepare(
      `select * from notes where space_id = ? and path = ? and kind = 'file' and deleted = 0`,
    )
      .bind(space, path)
      .first<Note>()
    if (there && (await opens(there))) return there
    const { results } = await env.DB.prepare(
      `select * from notes where space_id = ? and name_key = ? and kind = 'file' and deleted = 0
        order by path limit ?`,
    )
      .bind(space, nameKey(path.slice(path.lastIndexOf('/') + 1)), MOST_ALIKE)
      .all<Note>()
    const named = name.includes('/') ? results.filter((one) => nameKey(one.path) === nameKey(path)) : results
    for (const file of named.slice(0, MOST_NAMED)) if (await opens(file)) return file
  }
  return null
}
export const sharedBelow = new Hono<App>()
sharedBelow.get('/:noteId/file', async (context) => {
  const who = context.get('who')
  const found = await reachedNote(context.env, who, context.req.param('noteId').slice(0, ID_LIMIT))
  if (!found || found.note.deleted) return context.json({ error: NO_SUCH_NOTE }, 404)
  const { src = '', plain } = context.req.query()
  const file = await fileFor(context.env, who, found, src, plain === '1')
  return (file ? await fileAnswer(context, file.hash) : null) ?? context.json({ error: NO_SUCH_FILE }, 404)
})
sharedBelow.post('/:noteId/notes', async (context) => {
  const who = context.get('who')
  const found = await reachedNote(context.env, who, context.req.param('noteId').slice(0, ID_LIMIT))
  if (!found || found.note.deleted) return context.json({ error: NO_SUCH_NOTE }, 404)
  if (!allows(found.space.role, 'write')) return context.json({ error: refusal('write') }, 403)
  const folder = await folderHeadedBy(context.env, found.note.id)
  if (!folder || !(await opensFolder(context.env, who, found, 'write'))) {
    return context.json({ error: NOT_A_FOLDER }, 403)
  }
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
    note = await addNote(context.env, space.id, path, content, whoIs(who), device, undefined, whoIs(who))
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
