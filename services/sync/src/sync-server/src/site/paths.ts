import { chunks, places } from '../bound'
import type { Env, Note } from '../types'
import { readFront, type NoteFront } from './front'

function slugFor(path: string): string {
  return path
    .replace(/\.(md|markdown|mdown|mkd)$/i, '')
    .split('/')
    .map((part) =>
      part
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
        .replace(/^-|-$/g, '')
        .normalize('NFC'),
    )
    .filter(Boolean)
    .join('/')
}
const MOST_REMEMBERED = 50
function pathsOf(path: string, front: NoteFront): string[] {
  const where = front.permalink ?? slugFor(path)
  return [...new Set([where, ...(front.aliases ?? [])])].filter(Boolean)
}
export async function rememberOldPaths(
  env: Env,
  was: Pick<Note, 'id' | 'space_id' | 'path' | 'front'>,
  path: string,
  front: NoteFront,
): Promise<void> {
  const before = pathsOf(was.path, readFront(was.front))
  const after = new Set(pathsOf(path, front))
  const gone = before.filter((one) => !after.has(one)).slice(0, MOST_REMEMBERED)
  if (!gone.length) return
  const at = Date.now()
  const writes = gone.map((slug) =>
    env.DB.prepare(
      `insert into blog_paths (space_id, slug, note_id, at) values (?, ?, ?, ?)
        on conflict (space_id, slug) do update set note_id = excluded.note_id, at = excluded.at`,
    ).bind(was.space_id, slug, was.id, at),
  )
  writes.push(
    env.DB.prepare(
      `delete from blog_paths where note_id = ? and slug not in (
         select slug from blog_paths where note_id = ? order by at desc limit ?
       )`,
    ).bind(was.id, was.id, MOST_REMEMBERED),
  )
  await env.DB.batch(writes)
}
export async function followOnlyNote(
  env: Env,
  spaceId: string,
  moves: readonly Pick<Moved, 'from' | 'to'>[],
  gone: readonly string[],
): Promise<void> {
  if (!moves.length && !gone.length) return
  const space = await env.DB.prepare('select blog_note from spaces where id = ?')
    .bind(spaceId)
    .first<{ blog_note: string | null }>()
  const pinned = space?.blog_note
  if (!pinned) return
  if (gone.includes(pinned)) {
    await env.DB.prepare('update spaces set blog_enabled = 0 where id = ? and blog_note = ?')
      .bind(spaceId, pinned)
      .run()
    return
  }
  const to = moves.find((one) => one.from === pinned)?.to
  if (to === undefined || to === pinned) return
  await env.DB.prepare('update spaces set blog_note = ? where id = ? and blog_note = ?').bind(to, spaceId, pinned).run()
}
const MOST_MOVES_REMEMBERED = 500
export interface Moved {
  id: string
  from: string
  to: string
}
export async function rememberMoves(env: Env, spaceId: string, moves: readonly Moved[]): Promise<void> {
  if (!moves.length) return
  const space = await env.DB.prepare('select blog_enabled from spaces where id = ?')
    .bind(spaceId)
    .first<{ blog_enabled: number }>()
  if (!space?.blog_enabled) return
  for (const piece of chunks(moves.slice(0, MOST_MOVES_REMEMBERED))) {
    const { results } = await env.DB.prepare(
      `select id, front from notes where space_id = ? and id in (${places(piece.length)})`,
    )
      .bind(spaceId, ...piece.map((one) => one.id))
      .all<{ id: string; front: string | null }>()
    const fronts = new Map(results.map((one) => [one.id, one.front]))
    for (const one of piece) {
      if (!fronts.has(one.id)) continue
      const front = fronts.get(one.id) ?? null
      await rememberOldPaths(env, { id: one.id, space_id: spaceId, path: one.from, front }, one.to, readFront(front))
    }
  }
}
