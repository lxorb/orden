import { bookmarkFault, isBookmarkId, MOST_BOOKMARKS } from '@orden/sync-core'
import type { Context } from 'hono'
import { among, type App, type Env, isObject, listIn, now, personOf, type Whoever } from '../../../sync-server/src/api'
import { MINE } from '../hub/told'
import { isBasedOn, stamped } from './columns'
import { spaceOf } from './space'

const KINDS = ['note', 'folder', 'heading', 'search', 'block', 'group', 'graph'] as const
type Kind = (typeof KINDS)[number]
const LONGEST_PARENT = 100
export interface Bookmark {
  kind: Kind
  path: string
  text: string
  parent?: string
  view?: string
  id?: string
}
function wrong(one: unknown): string | null {
  if (!isObject(one)) return 'a bookmark must be an object'
  const { parent } = one
  if (parent !== undefined && (typeof parent !== 'string' || parent.length > LONGEST_PARENT)) {
    return `a bookmark's group must be text of at most ${LONGEST_PARENT} characters`
  }
  return bookmarkFault(one, KINDS)
}
function readBookmarks(raw: string): Bookmark[] {
  return (listIn(raw) ?? []).filter((one): one is Bookmark => wrong(one) === null).slice(0, MOST_BOOKMARKS)
}
function kept({ kind, path, text, parent, view, id }: Bookmark): Bookmark {
  return {
    kind,
    path,
    text,
    ...(parent ? { parent } : {}),
    ...(view ? { view } : {}),
    ...(isBookmarkId(id) ? { id } : {}),
  }
}
export async function ownRows(env: Env, holder: string, spaces: readonly string[]): Promise<Map<string, string>> {
  const rows = await among<{ space_id: string; bookmarks: string }>(
    env,
    spaces,
    `select space_id, bookmarks from space_bookmarks
      where holder = ?2 and space_id in (select value from json_each(?1))`,
    holder,
  )
  return new Map(rows.map((row) => [row.space_id, row.bookmarks]))
}
export async function ownBookmarks(env: Env, who: Whoever, spaces: readonly string[]) {
  const rows = await ownRows(env, personOf(who), spaces)
  return new Map([...rows].map(([space, raw]) => [space, readBookmarks(raw)]))
}
export function wrongBookmarks(sent: unknown): string | null {
  if (!Array.isArray(sent)) return 'bookmarks must be a list'
  if (sent.length > MOST_BOOKMARKS) return `bookmarks holds at most ${MOST_BOOKMARKS} entries`
  return sent.map(wrong).find((one) => one !== null) ?? null
}
export const keptBookmarks = (sent: unknown): Bookmark[] => (sent as Bookmark[]).map(kept)
export async function writeBookmarks(
  context: Context<App>,
  { bookmarks }: { bookmarks: Bookmark[] },
  was: unknown,
): Promise<{ bookmarks: Bookmark[] } | null> {
  context.set('changed', MINE)
  const { env } = context
  const space = spaceOf(context).id
  const holder = personOf(context.get('who'))
  const held = async () => (await ownRows(env, holder, [space])).get(space) ?? ''
  const over = was === undefined ? null : await held()
  if (over === null || isBasedOn(was, { bookmarks: readBookmarks(over) })) {
    const at = now()
    const [put] = await env.DB.batch([
      env.DB.prepare(
        `insert into space_bookmarks (space_id, holder, bookmarks, updated_at) values (?1, ?2, ?3, ?4)
           on conflict (space_id, holder) do update set bookmarks = excluded.bookmarks, updated_at = excluded.updated_at
             where ?5 is null or space_bookmarks.bookmarks = ?5`,
      ).bind(space, holder, JSON.stringify(bookmarks), at, over),
      env.DB.prepare(`update spaces set ${stamped('?')} where id = ?`).bind(at, space),
    ])
    if (put?.meta.changes) return null
  }
  return { bookmarks: readBookmarks(await held()) }
}
