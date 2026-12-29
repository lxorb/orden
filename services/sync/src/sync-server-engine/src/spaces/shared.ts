import { Hono } from 'hono'
import { holderOf, isChatTarget, isPdfTarget } from '@orden/markdown/links'
import { kindOfName } from '@orden/sync-core'
import {
  type App,
  headsFolder,
  inFolderOf,
  keptFrom,
  NO_SUCH_NOTE,
  programShut,
  sharesAlone,
  webNoteIn,
  whoIs,
} from '../../../sync-server/src/api'
import { reachedNote } from '../notes'
import { opensFolder } from './below'
import { readArranged } from './columns'
import { listsOf } from './lists'
import { asRows } from './placed'
import { PERSON, seatsOf, takeOut } from './seats'
import { ID_LIMIT, itemName, personName } from './share'
import { type Given, MOST_ITEMS } from './space'
import { looksOf } from './tree-looks'

interface SharedItem {
  id: string
  path: string
  updated_at: number
  role: Given
  folder: number | null
  space_id: string
  space_name: string
  vault: string | null
  owner_name: string | null
  owner_email: string
}
export function presentItem(item: SharedItem) {
  return {
    id: item.id,
    path: item.path,
    name: itemName(item.path),
    role: item.role,
    folder: item.folder === 1,
    updatedAt: item.updated_at,
    owner: { name: personName({ name: item.owner_name, email: item.owner_email }) },
    space: { id: item.space_id, name: item.space_name, vault: item.vault !== null },
  }
}
export const sharedWithMe = new Hono<App>()
sharedWithMe.get('/', async (context) => {
  const [seats, me] = seatsOf(context.get('who'))
  const { results } = await context.env.DB.prepare(
    `select n.id, n.path, n.updated_at, m.role, n.shares_folder = n.folder_id as folder,
            sp.id as space_id, sp.name as space_name, sp.vault, u.name as owner_name, u.email as owner_email
       from ${seats} m
       join notes n on n.id = m.item and n.deleted = 0 and not ${webNoteIn('n')}
       join spaces sp on sp.id = m.space_id and sp.deleted = 0
       join users u on u.id = sp.user_id
      where m.${PERSON[seats]} = ?1 and m.item <> '' ${seats === 'guest_members' ? 'and m.joined_at is not null' : ''}
      order by u.email, n.path limit ?2`,
  )
    .bind(me, MOST_ITEMS)
    .all<SharedItem>()
  return context.json({ shared: results.map(presentItem) })
})
const MOST_IN_A_TREE = 2000
interface TreeNote {
  id: string
  hash: string
  path: string
  updated_at: number
  kind: string | null
  meta: string | null
  front: string | null
  front_rev: number | null
}
function treeRow(path: string, kind: string | null, paths: ReadonlySet<string>): boolean {
  if (path.split('/').some((part) => part.startsWith('.')) || isChatTarget(path)) return false
  if (kind !== 'file') return true
  const holder = holderOf(path)
  return isPdfTarget(path) && !(holder && paths.has(holder))
}
sharedWithMe.get('/:noteId/tree', async (context) => {
  const { env } = context
  const who = context.get('who')
  const found = await reachedNote(env, who, context.req.param('noteId').slice(0, ID_LIMIT))
  if (!found || found.note.deleted) return context.json({ error: NO_SUCH_NOTE }, 404)
  const { note: root, space } = found
  const columns = 't.id, t.hash, t.path, t.updated_at, t.kind, t.meta, t.front, t.front_rev'
  const own = await env.DB.prepare(`select ${columns}, ${headsFolder('t')} as heads from notes t where t.id = ?`)
    .bind(root.id)
    .first<TreeNote & { heads: number }>()
  if (!own) return context.json({ error: NO_SUCH_NOTE }, 404)
  const opens = await opensFolder(env, who, found, 'read')
  const below = env.DB.prepare(
    `select ${columns} from notes r
       join notes t on t.space_id = r.space_id and t.deleted = 0 and ${inFolderOf('r', 't')} and ${headsFolder('r')}
      where r.id = ?2 and r.space_id = ?1 and t.id <> ?2
        and (t.kind = 'file' or ${sharesAlone('t')}) and not ${keptFrom('t', '?3')}
      order by t.path limit ?4`,
  ).bind(space.id, root.id, whoIs(who), MOST_IN_A_TREE - 1)
  const results = opens ? (await below.all<TreeNote>()).results : []
  const shut = await programShut(env, who)
  const folder = own.path.slice(0, own.path.lastIndexOf('/') + 1)
  const inside = (path: string) => path.slice(folder.length)
  const listed = [own, ...results].sort((one, other) => (one.path < other.path ? -1 : one.path > other.path ? 1 : 0))
  const paths = new Set(listed.map((one) => inside(one.path)))
  const shown = listed.filter(
    (one) =>
      one.path.startsWith(folder) &&
      !shut?.(space.id, one.path) &&
      (one.id === root.id || treeRow(inside(one.path), one.kind, paths)),
  )
  const [lists] = await listsOf(env, who, [space])
  const looks = await looksOf(env, space.id, shown, lists ?? { icons: {}, tints: {} })
  const file = inside(own.path)
  const within = <T>(entries: Iterable<readonly [string, T]>) =>
    Object.fromEntries(
      [...entries]
        .filter(([key]) => `${key}/`.startsWith(folder))
        .map(([key, value]) => [key.slice(folder.length), value]),
    )
  const folders = own.heads && opens ? within(looks.folders) : {}
  const stored = readArranged(space.arranged)
  return context.json({
    root: { id: root.id, path: file },
    arranged: opens ? within(Object.entries(await asRows(env, space, stored, stored))) : {},
    ...(Object.keys(folders).length ? { folders } : {}),
    notes: shown.map((one) => ({
      id: one.id,
      path: inside(one.path),
      title: itemName(one.path),
      kind: one.kind === 'file' ? 'file' : kindOfName(one.path),
      updatedAt: one.updated_at,
      ...looks.notes.get(one.id),
    })),
  })
})
sharedWithMe.delete('/:noteId', async (context) => {
  const noteId = context.req.param('noteId').slice(0, ID_LIMIT)
  const note = await context.env.DB.prepare('select space_id from notes where id = ?')
    .bind(noteId)
    .first<{ space_id: string }>()
  const [seats, me] = seatsOf(context.get('who'))
  if (note) {
    context.set('changed', note.space_id)
    await takeOut(context.env, seats, [note.space_id, noteId, me])
  }
  return context.json({ ok: true })
})
