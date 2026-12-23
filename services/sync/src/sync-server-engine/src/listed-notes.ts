import { noteRowsOf } from '@orden/scan/rows'
import { metaFromText } from '@orden/sync-core'
import { type Env, type Note, type Space } from '../../sync-server/src/api'
import { noteText } from './text'

const AT_ONCE = 32
const MARKDOWN = /\.(md|markdown|mdown|mkd)$/i
export const isMarkdown = (path: string): boolean => MARKDOWN.test(path)
export const withoutMarkdown = (path: string): string => path.replace(MARKDOWN, '')
export type ListedNote = Pick<Note, 'id' | 'hash' | 'path' | 'meta' | 'size' | 'updated_at'>
export function wordsNoteAt(env: Env, spaceId: string, path: string): Promise<Note | null> {
  return env.DB.prepare("select * from notes where space_id = ? and path = ? and deleted = 0 and kind != 'file'")
    .bind(spaceId, path)
    .first<Note>()
}
export async function wordsNotesIn(env: Env, spaceId: string, most: number): Promise<ListedNote[]> {
  const { results } = await env.DB.prepare(
    `select id, hash, path, meta, size, updated_at from notes where space_id = ? and deleted = 0 and kind != 'file'
      order by path limit ?`,
  )
    .bind(spaceId, most)
    .all<ListedNote>()
  return results
}
export async function baseRowsOf(
  env: Env,
  space: Pick<Space, 'id' | 'name'>,
  notes: readonly ListedNote[],
): Promise<ReturnType<typeof noteRowsOf>> {
  const rows: ReturnType<typeof noteRowsOf> = []
  for (let at = 0; at < notes.length; at += AT_ONCE) {
    const batch = notes.slice(at, at + AT_ONCE)
    const bodies = await Promise.all(batch.map((one) => noteText(env, space.id, one)))
    batch.forEach((one, index) => {
      const read = noteRowsOf({ root: space.id, name: space.name }, one.path, bodies[index] ?? '', {
        stamp: { size: one.size, mtime: one.updated_at, ctime: 0 },
        meta: metaFromText(one.meta) ?? null,
      })
      rows.push(...read.filter((row) => row.kind !== 'task'))
    })
  }
  return rows
}
