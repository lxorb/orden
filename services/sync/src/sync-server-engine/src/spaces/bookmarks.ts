import { LONGEST_PATH, staysInside } from '@orden/markdown/paths'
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
import { CHANGED_SINCE, fits, isBasedOn } from './columns'
import { atLeast, spaceOf } from './space'

const MOST = 60
const LONGEST_TEXT = 200
const KINDS = ['note', 'folder', 'heading', 'search', 'block', 'group', 'graph'] as const
type Kind = (typeof KINDS)[number]
const LONGEST_PARENT = 100
const LONGEST_VIEW = 400
export interface Bookmark {
  kind: Kind
  path: string
  text: string
  parent?: string
  view?: string
  id?: string
}
const LONGEST_ID = 64
const isText = (value: unknown, longest: number): value is string =>
  typeof value === 'string' && value.length <= longest
function wrong(one: unknown): string | null {
  if (!isObject(one)) return 'a bookmark must be an object'
  const { kind, path, text, parent, view } = one
  if (!KINDS.some((known) => known === kind)) return 'a bookmark must say what kind it is'
  if (!isText(path, LONGEST_PATH)) return `a bookmark's path must be text of at most ${LONGEST_PATH} characters`
  if (!isText(text, LONGEST_TEXT)) return `a bookmark's text must be text of at most ${LONGEST_TEXT} characters`
  if (parent !== undefined && !isText(parent, LONGEST_PARENT)) {
    return `a bookmark's group must be text of at most ${LONGEST_PARENT} characters`
  }
  if (view !== undefined && !isText(view, LONGEST_VIEW)) {
    return `a bookmarked view must be text of at most ${LONGEST_VIEW} characters`
  }
  return staysInside(path) ? null : 'a bookmark points inside its own space'
}
function readBookmarks(raw: string): Bookmark[] {
  return (listIn(raw) ?? []).filter((one): one is Bookmark => wrong(one) === null).slice(0, MOST)
}
function kept({ kind, path, text, parent, view, id }: Bookmark): Bookmark {
  return {
    kind,
    path,
    text,
    ...(parent ? { parent } : {}),
    ...(view ? { view } : {}),
    ...(id && isText(id, LONGEST_ID) ? { id } : {}),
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
  if (sent.length > MOST) return context.json({ error: `bookmarks holds at most ${MOST} entries` }, 400)
  const problem = sent.map(wrong).find((one) => one !== null)
  if (problem) return context.json({ error: problem }, 400)
  const list = (sent as Bookmark[]).map(kept)
  const written = JSON.stringify(list)
  if (!fits(written, 'bookmarks')) return context.json({ error: 'that is more bookmarks than a space holds' }, 413)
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
      context.env.DB.prepare('update spaces set updated_at = ? where id = ?').bind(at, space),
    ])
    if (put?.meta.changes) return context.json({ bookmarks: list })
  }
  return context.json({ error: CHANGED_SINCE, bookmarks: readBookmarks(await held()) }, 409)
})
