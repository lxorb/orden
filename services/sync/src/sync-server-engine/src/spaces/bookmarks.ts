import { bookmarkFault, isBookmarkId, MOST_BOOKMARKS } from '@orden/sync-core'
import { Hono } from 'hono'
import {
  among,
  type App,
  type Env,
  isObject,
  listIn,
  NOT_AN_OBJECT,
  now,
  objectBody,
  personOf,
  type Whoever,
} from '../../../sync-server/src/api'
import { MINE } from '../hub/told'
import { CHANGED_SINCE, isBasedOn, stamped } from './columns'
import { atLeast, spaceOf } from './space'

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
export async function ownBookmarks(env: Env, who: Whoever, spaceIds: readonly string[]) {
  const found = await among<{ space_id: string; bookmarks: string }>(
    env,
    spaceIds,
    `select space_id, bookmarks from space_bookmarks
      where holder = ?2 and space_id in (select value from json_each(?1))`,
    personOf(who),
  )
  return new Map(found.map((row) => [row.space_id, readBookmarks(row.bookmarks)]))
}
export const bookmarks = new Hono<App>().put('/:id/bookmarks', atLeast('read'), async (context) => {
  const body = await objectBody(context)
  if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
  const sent = body.bookmarks
  if (!Array.isArray(sent)) return context.json({ error: 'bookmarks must be a list' }, 400)
  if (sent.length > MOST_BOOKMARKS) {
    return context.json({ error: `bookmarks holds at most ${MOST_BOOKMARKS} entries` }, 400)
  }
  const problem = sent.map(wrong).find((one) => one !== null)
  if (problem) return context.json({ error: problem }, 400)
  const list = (sent as Bookmark[]).map(kept)
  context.set('changed', MINE)
  const written = JSON.stringify(list)
  const space = spaceOf(context).id
  const holder = personOf(context.get('who'))
  const held = async () => {
    const row = await context.env.DB.prepare('select bookmarks from space_bookmarks where space_id = ? and holder = ?')
      .bind(space, holder)
      .first<{ bookmarks: string }>()
    return row?.bookmarks ?? ''
  }
  const over = body.was === undefined ? null : await held()
  if (over === null || isBasedOn(body.was, { bookmarks: readBookmarks(over) })) {
    const at = now()
    const [put] = await context.env.DB.batch([
      context.env.DB.prepare(
        `insert into space_bookmarks (space_id, holder, bookmarks, updated_at) values (?1, ?2, ?3, ?4)
           on conflict (space_id, holder) do update set bookmarks = excluded.bookmarks, updated_at = excluded.updated_at
             where ?5 is null or space_bookmarks.bookmarks = ?5`,
      ).bind(space, holder, written, at, over),
      context.env.DB.prepare(`update spaces set ${stamped('?')} where id = ?`).bind(at, space),
    ])
    if (put?.meta.changes) return context.json({ bookmarks: list })
  }
  return context.json({ error: CHANGED_SINCE, bookmarks: readBookmarks(await held()) }, 409)
})
