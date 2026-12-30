import type { Context, MiddlewareHandler } from 'hono'
import { roleFor } from '@orden/sync-core'
import {
  among,
  type App,
  type Env,
  guestIsIn,
  NO_SUCH_SPACE,
  type Note,
  now,
  type Reached,
  type Role,
  type Space,
  type Whoever,
  heldUnder,
  inFolderOf,
  under,
} from '../../../sync-server/src/api'
import { spaceSeen } from './seen'
import type { Bookmark } from './bookmarks'
import { readArranged, readGraph, readSort } from './columns'
import { listsOf } from './lists'
import { isPad } from './pad-id'

export const LISTED = [
  'id',
  'user_id',
  'name',
  'position',
  'icon',
  'tint',
  'chats',
  'created_at',
  'updated_at',
] as const
export const SETUP = ['icons', 'tints', 'graph', 'excluded', 'arranged', 'archived', 'sort', 'vault'] as const
export type Listed = Pick<Space, (typeof LISTED)[number]>
export type Setup = Pick<Space, 'id' | (typeof SETUP)[number]>
const NO_BLOG = {
  enabled: false,
  subdomain: null,
  domain: null,
  title: null,
  note: null,
  dns: [],
  site: { rules: { include: [], exclude: [], otherwise: 'all' }, password: false },
}
export type Given = 'write' | 'read'
export function isGiven(value: unknown): value is Given {
  return value === 'write' || value === 'read'
}
function isRole(value: unknown): value is Role {
  return value === 'owner' || isGiven(value)
}
export const allows = (held: Role, needed: Role): boolean => roleFor('words', { whole: held, page: needed }) === held
export type Asking = Whoever & { program?: true }
export type Doors = 'spaces' | 'the pad too'
export const MOST_OWN_SPACES = 500
export const TOO_MANY_SPACES = `that is as many spaces as one account keeps (${MOST_OWN_SPACES})`
export function spaceMade(
  env: Env,
  id: string,
  userId: string,
  name: string,
  icon: string | null = null,
): D1PreparedStatement {
  return env.DB.prepare(
    `insert into spaces (id, user_id, name, position, icon, created_at, updated_at, prepared_at)
     select ?1, ?2, ?3, coalesce(max(position), -1) + 1, ?4, ?5, ?5, ?5
       from spaces where user_id = ?2 and deleted = 0 having count(*) < ?6
     on conflict (id) do nothing
     returning *`,
  ).bind(id, userId, name, icon, now(), MOST_OWN_SPACES)
}
const writesAPage = (seats: string, isTheirs: string): string =>
  `exists (select 1 from ${seats} page
            where page.space_id = sp.id and ${isTheirs} and page.item <> '' and page.role = 'write') as writes_a_page`
const REACHED = `select sp.*,
    case when sp.user_id = ?2 then 'owner' else m.role end as role,
    case when sp.user_id = ?2 then 1 else coalesce(m.admin, 0) end as manages,
    ${writesAPage('space_members', 'page.email = ?3')},
    m.seen_at as seen_at
  from spaces sp
  left join space_members m on m.space_id = sp.id and m.email = ?3 and m.item = ''
 where sp.id = ?1 and sp.deleted = 0`
const GUEST_REACHED = `select sp.*, g.role as role, 0 as manages, g.seen_at as seen_at,
    ${writesAPage('guest_members', 'page.guest_id = ?2')}
  from spaces sp
  join guest_members g on g.space_id = sp.id and g.guest_id = ?2 and g.item = '' and ${guestIsIn('g')}
 where sp.id = ?1 and sp.deleted = 0`
const ITEM_REACHED = `select sp.*, m.role as role
  from spaces sp
  join space_members m on ${heldUnder('m', false, '?2', 'sp.id', '?3')}
 where sp.id = ?1 and sp.deleted = 0`
const GUEST_ITEM_REACHED = `select sp.*, g.role as role
  from spaces sp
  join guest_members g on ${heldUnder('g', true, '?2', 'sp.id', '?3')}
 where sp.id = ?1 and sp.deleted = 0`
export async function reachedSpace(
  env: Env,
  who: Asking,
  spaceId: string,
  doors: Doors = 'spaces',
): Promise<Reached | null> {
  const pad = isPad(spaceId)
  if (pad && (doors === 'spaces' || who.program)) return null
  const asked =
    who.kind === 'guest'
      ? env.DB.prepare(GUEST_REACHED).bind(spaceId, who.guest.id)
      : env.DB.prepare(REACHED).bind(spaceId, who.user.id, who.user.email)
  const row = await asked.first<Space & { role: string | null; manages: number }>()
  if (!row || !isRole(row.role) || (pad && row.role !== 'owner')) return null
  return { ...row, role: row.role, manages: row.manages === 1 }
}
async function reachedItem(env: Env, who: Whoever, note: { id: string; space_id: string }): Promise<Reached | null> {
  const row =
    who.kind === 'user'
      ? await env.DB.prepare(ITEM_REACHED)
          .bind(note.space_id, who.user.email, note.id)
          .first<Space & { role: string | null }>()
      : await env.DB.prepare(GUEST_ITEM_REACHED)
          .bind(note.space_id, who.guest.id, note.id)
          .first<Space & { role: string | null }>()
  if (!row || !isRole(row.role)) return null
  return { ...row, role: row.role, manages: false }
}
export interface Standing {
  space: Reached
  whole: Role | null
}
export const holdsWhole = ({ whole }: Pick<Standing, 'whole'>, needed: Role): boolean =>
  whole !== null && allows(whole, needed)
export async function standingAt(
  env: Env,
  who: Asking,
  note: Pick<Note, 'id' | 'space_id' | 'deleted'>,
  known?: Reached | null,
  doors: Doors = 'spaces',
): Promise<Standing | null> {
  const space = known === undefined ? await reachedSpace(env, who, note.space_id, doors) : known
  if (!space && isPad(note.space_id)) return null
  const whole = space?.role ?? null
  const asksThePage = !note.deleted && (!space || (whole === 'read' && space.writes_a_page === 1))
  const page = asksThePage ? await reachedItem(env, who, note) : null
  const held = space ?? page
  const role = roleFor('words', { whole, page: page?.role ?? null })
  return held && role && { space: { ...held, role }, whole }
}
function gate(param: string, refused: (space: Reached) => string | null, doors?: Doors): MiddlewareHandler<App> {
  return async (context, next) => {
    const space = await reachedSpace(context.env, context.get('who'), context.req.param(param) ?? '', doors)
    if (!space) return context.json({ error: NO_SUCH_SPACE }, 404)
    const refusal = refused(space)
    if (refusal) return context.json({ error: refusal }, 403)
    context.set('space', space)
    await spaceSeen(context.env, context.get('who'), space, context.req.raw.cf, now())
    await next()
  }
}
export function atLeast(needed: Role, param = 'id', doors?: Doors) {
  return gate(param, (space) => (allows(space.role, needed) ? null : refusal(needed)), doors)
}
export const ONLY_THOSE_WHO_MANAGE = 'only the owner or an admin can do that'
export function manages() {
  return gate('id', (space) => (space.manages ? null : ONLY_THOSE_WHO_MANAGE))
}
export function refusal(needed: Role): string {
  return needed === 'owner' ? 'only the owner can do that' : 'you can only read this space'
}
export function spaceOf(context: Context<App>): Reached {
  return context.get('space')
}
export async function sharedAmong(env: Env, spaceIds: readonly string[]): Promise<Set<string>> {
  const found = await among<{ space_id: string }>(
    env,
    spaceIds,
    `select space_id from space_members where space_id in (select value from json_each(?1)) and item = ''
     union select space_id from guest_members
      where space_id in (select value from json_each(?1)) and item = '' and joined_at is not null`,
  )
  return new Set(found.map((row) => row.space_id))
}
const somebodyIn = (item: string) =>
  `(exists (select 1 from space_members m where m.space_id = ?1 and m.item = ${item})
    or exists (select 1 from guest_members g where g.space_id = ?1 and g.item = ${item} and g.joined_at is not null))`
export const marked = (env: Env, spaceId: string, item: string): D1PreparedStatement =>
  env.DB.prepare(
    `insert or ignore into once_shared (space_id, item, at) select ?1, ?2, ?3 where ${somebodyIn('?2')}`,
  ).bind(spaceId, item, now())
export const markedTheirs = (env: Env, spaceId: string, ids: readonly string[]): D1PreparedStatement =>
  env.DB.prepare('insert or ignore into once_shared (space_id, item, at) select ?1, value, ?3 from json_each(?2)').bind(
    spaceId,
    JSON.stringify(ids),
    now(),
  )
const SHARED_OR_ONCE = `select item from space_members where space_id = ?1 and item <> ''
  union select item from guest_members where space_id = ?1 and item <> '' and joined_at is not null
  union select item from space_links where space_id = ?1 and item <> '' and mode = 'open'
  union select item from once_shared where space_id = ?1 and item <> ''`
export function marksKept(
  env: Env,
  spaceId: string,
  ids: readonly string[],
  when = 'true',
  ...given: (string | null)[]
): D1PreparedStatement {
  return env.DB.prepare(
    `insert or ignore into once_shared (space_id, item, at)
     select ?1, n.id, ?3 from notes n
      where n.id in (select value from json_each(?2)) and n.space_id = ?1 and n.deleted = 0
        and exists (select 1 from (${SHARED_OR_ONCE}) x where ${under('?1', 'x.item', 'n.id')})
     union
     select ?1, n.id, ?3 from (${SHARED_OR_ONCE}) x
       cross join notes r on r.id = x.item and r.space_id = ?1 and r.deleted = 0
       cross join notes n on n.space_id = ?1 and n.deleted = 0 and ${inFolderOf('r', 'n')}
      where x.item in (select value from json_each(?2)) and ${under('?1', 'x.item', 'n.id')} and ${when}`,
  ).bind(spaceId, JSON.stringify(ids), now(), ...given)
}
export async function trustAgain(env: Env, spaceId: string): Promise<void> {
  await env.DB.prepare(`delete from once_shared where space_id = ?1 and not ${somebodyIn('once_shared.item')}`)
    .bind(spaceId)
    .run()
}
export const MOST_ITEMS = 200
const OPEN_LINKS = `select space_id, item from space_links
   where space_id in (select value from json_each(?1)) and item <> '' and mode = 'open'`
const ITEMS_SHARED = `${OPEN_LINKS}
  union select space_id, item from space_members where space_id in (select value from json_each(?1)) and item <> ''
  union select space_id, item from guest_members
   where space_id in (select value from json_each(?1)) and item <> '' and joined_at is not null`
const MOST_MARKS = 1000
export async function onceSharedAmong(
  env: Env,
  spaceIds: readonly string[],
): Promise<{ spaces: Set<string>; items: Map<string, string[]>; folders: Map<string, string[]> }> {
  const spaces = new Set<string>()
  const items = new Map<string, string[]>()
  const folders = new Map<string, string[]>()
  const found = await among<{ space_id: string; item: string; folder: string | null; covered: number }>(
    env,
    spaceIds,
    `with x as materialized (${ITEMS_SHARED}
       union select space_id, item from once_shared where space_id in (select value from json_each(?1))),
     wide as materialized (select r.id, r.space_id, r.folder_id, r.path from x join notes r on r.id = x.item and r.space_id = x.space_id
       where r.deleted = 0 and r.shares_folder = r.folder_id)
     select x.space_id, x.item, w.folder_id as folder, n.deleted = 1 or (w.id is null and exists (
         select 1 from wide r where r.space_id = x.space_id and ${inFolderOf('r', 'n')})) as covered
       from x left join notes n on n.id = x.item and n.space_id = x.space_id
       left join wide w on w.id = n.id
      where x.item = '' or n.id is not null order by covered`,
  )
  const add = (to: Map<string, string[]>, space: string, id: string) => {
    const held = to.get(space)
    if (held) held.push(id)
    else to.set(space, [id])
  }
  for (const { space_id, item, folder, covered } of found) {
    if (!item || items.get(space_id)?.length === MOST_MARKS) {
      if (!covered) spaces.add(space_id)
      continue
    }
    add(items, space_id, item)
    if (folder) add(folders, space_id, folder)
  }
  return { spaces, items, folders }
}
async function itemsIn(env: Env, spaceIds: readonly string[], sql: string): Promise<Map<string, string[]>> {
  const found = await among<{ space_id: string; item: string }>(env, spaceIds, sql)
  const out = new Map<string, string[]>()
  for (const { space_id, item } of found) out.set(space_id, [...(out.get(space_id) ?? []), item].slice(0, MOST_ITEMS))
  return out
}
export function itemsSharedIn(env: Env, spaceIds: readonly string[]): Promise<Map<string, string[]>> {
  return itemsIn(env, spaceIds, ITEMS_SHARED)
}
export function itemsWithFolderIn(env: Env, spaceIds: readonly string[]): Promise<Map<string, string[]>> {
  return itemsIn(
    env,
    spaceIds,
    `select x.space_id, x.item from (${ITEMS_SHARED}) x
       cross join notes n on n.id = x.item and n.shares_folder = n.folder_id`,
  )
}
export function itemsLinkedIn(env: Env, spaceIds: readonly string[]): Promise<Map<string, string[]>> {
  return itemsIn(
    env,
    spaceIds,
    `${OPEN_LINKS} union
     select space_id, note_id as item from published_notes where space_id in (select value from json_each(?1))`,
  )
}
export async function notesAmong(env: Env, spaceIds: readonly string[]): Promise<Map<string, number>> {
  const found = await among<{ space_id: string; notes: number }>(
    env,
    spaceIds,
    `select space_id, count(*) as notes from notes
      where space_id in (select value from json_each(?1)) and deleted = 0 and kind != 'file'
      group by space_id`,
  )
  return new Map(found.map((row) => [row.space_id, row.notes]))
}
export async function presentSetups(env: Env, who: Whoever, spaces: readonly Setup[]) {
  const lists = await listsOf(env, who, spaces)
  return spaces.map((space, at) => ({
    ...lists[at],
    graph: readGraph(space.graph),
    arranged: readArranged(space.arranged),
    sort: readSort(space.sort),
    vault: space.vault ?? null,
  }))
}
export const presentSpace = async (env: Env, who: Whoever, space: Listed & Setup, ...said: Said) => ({
  ...presentListed(space, ...said),
  ...(await presentSetups(env, who, [space]))[0],
})
type Said = Parameters<typeof presentListed> extends [Listed, ...infer Rest] ? Rest : never
export function presentListed(
  space: Listed,
  role: Role = 'owner',
  shared = false,
  notes = 0,
  sharedItems: readonly string[] = [],
  admin = false,
  bookmarks: readonly Bookmark[] = [],
) {
  return {
    id: space.id,
    name: space.name,
    position: space.position,
    icon: space.icon,
    tint: space.tint,
    notes,
    role,
    admin,
    shared: shared || role !== 'owner',
    chats: space.chats === 1,
    sharedItems: [...sharedItems],
    bookmarks: [...bookmarks],
    createdAt: space.created_at,
    updatedAt: space.updated_at,
    blog: NO_BLOG,
  }
}
