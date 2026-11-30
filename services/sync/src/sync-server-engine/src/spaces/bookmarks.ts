import { Hono } from 'hono'
import {
  askInChunks,
  type Env,
  listIn,
  LONGEST_PATH,
  NOT_AN_OBJECT,
  now,
  objectBody,
  places,
  staysInside,
  type Variables,
  type Whoever,
} from '../../../sync-server/src/api'
import { fits } from './columns'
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
function bookmarkId(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= LONGEST_ID ? value : null
}
function wrong(value: unknown): string | null {
  if (!Array.isArray(value)) return 'bookmarks must be a list'
  if (value.length > MOST) return `bookmarks holds at most ${MOST} entries`
  for (const one of value) {
    if (!one || typeof one !== 'object' || Array.isArray(one)) return 'a bookmark must be an object'
    const { kind, path, text } = one as Record<string, unknown>
    if (!KINDS.some((known) => known === kind)) return 'a bookmark must say what kind it is'
    if (typeof path !== 'string' || path.length > LONGEST_PATH) {
      return `a bookmark's path must be text of at most ${LONGEST_PATH} characters`
    }
    if (typeof text !== 'string' || text.length > LONGEST_TEXT) {
      return `a bookmark's text must be text of at most ${LONGEST_TEXT} characters`
    }
    const { parent, view } = one as Record<string, unknown>
    if (parent !== undefined && (typeof parent !== 'string' || parent.length > LONGEST_PARENT)) {
      return `a bookmark's group must be text of at most ${LONGEST_PARENT} characters`
    }
    if (view !== undefined && (typeof view !== 'string' || view.length > LONGEST_VIEW)) {
      return `a bookmarked view must be text of at most ${LONGEST_VIEW} characters`
    }
    if (!staysInside(path)) return 'a bookmark points inside its own space'
  }
  return null
}
export function readBookmarks(raw: string): Bookmark[] {
  const held = listIn(raw)
  if (!held) return []
  return held.filter((one): one is Bookmark => wrong([one]) === null).slice(0, MOST)
}
function kept(sent: Bookmark[]): Bookmark[] {
  return sent.map(({ kind, path, text, parent, view, id }) => {
    const entry = bookmarkId(id)
    return {
      kind,
      path,
      text,
      ...(parent ? { parent } : {}),
      ...(view ? { view } : {}),
      ...(entry ? { id: entry } : {}),
    }
  })
}
export function holderOf(who: Whoever): string {
  return who.kind === 'user' ? `user:${who.user.id}` : `guest:${who.guest.id}`
}
export async function ownBookmarks(env: Env, who: Whoever, spaceIds: readonly string[]) {
  const holder = holderOf(who)
  const found = await askInChunks(spaceIds, async (chunk) => {
    const { results } = await env.DB.prepare(
      `select space_id, bookmarks from space_bookmarks where holder = ? and space_id in (${places(chunk.length)})`,
    )
      .bind(holder, ...chunk)
      .all<{ space_id: string; bookmarks: string }>()
    return results
  })
  return new Map(found.map((row) => [row.space_id, readBookmarks(row.bookmarks)]))
}
export const bookmarks = new Hono<{ Bindings: Env; Variables: Variables }>().put(
  '/:id/bookmarks',
  atLeast('read'),
  async (context) => {
    const body = await objectBody(context)
    if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
    const problem = wrong(body.bookmarks)
    if (problem) return context.json({ error: problem }, 400)
    const list = kept(body.bookmarks as Bookmark[])
    const written = JSON.stringify(list)
    if (!fits(written, 'bookmarks')) return context.json({ error: 'that is more bookmarks than a space holds' }, 413)
    const space = spaceOf(context).id
    const at = now()
    await context.env.DB.batch([
      context.env.DB.prepare(
        `insert into space_bookmarks (space_id, holder, bookmarks, updated_at) values (?1, ?2, ?3, ?4)
         on conflict (space_id, holder) do update set bookmarks = excluded.bookmarks, updated_at = excluded.updated_at`,
      ).bind(space, holderOf(context.get('who')), written, at),
      context.env.DB.prepare('update spaces set updated_at = ? where id = ?').bind(at, space),
    ])
    return context.json({ bookmarks: list })
  },
)
