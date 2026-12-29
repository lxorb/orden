import { kindOfName } from '@orden/sync-core'
import {
  among,
  type Env,
  isObject,
  listIn,
  now,
  objectIn,
  personOf,
  type Space,
  whoIs,
  type Whoever,
  type Whose,
  whoseAt,
} from '../../../sync-server/src/api'
import { type Done, toldAfter } from '../activity'
import { archivedOf, excludedOf, iconsOf, isBasedOn, stamped, tintsOf } from './columns'

const READ = { archived: archivedOf, excluded: excludedOf, icons: iconsOf, tints: tintsOf }
type Name = keyof typeof READ
const NAMES = Object.keys(READ) as Name[]
export type Lists = { [One in Name]: ReturnType<(typeof READ)[One]> }
export type Listing = Pick<Space, Name | 'id'>
type Paths = string[] | Record<string, unknown>
type Place = readonly [space: string, path: string]
const pathsOf = (held: Paths): string[] => (Array.isArray(held) ? held : Object.keys(held))
const only = (held: Paths, fine: (path: string) => boolean): Paths =>
  Array.isArray(held) ? held.filter(fine) : Object.fromEntries(Object.entries(held).filter(([path]) => fine(path)))
function together(one: Paths, other: Paths): Paths {
  if (Array.isArray(one)) return [...new Set([...one, ...pathsOf(other)])]
  return Array.isArray(other) ? one : { ...one, ...other }
}
const unordered = (held: unknown) => (Array.isArray(held) ? [...(held as unknown[])].sort() : held)
const alike = (one: unknown, other: unknown) => isBasedOn({ held: unordered(one) }, { held: unordered(other) })
const sharedIn = (space: Listing, name: Name): Paths => READ[name](listIn(space[name]) ?? objectIn(space[name]))
const holderOf = (who: Whoever) => `${personOf(who)}/lists`
async function ownIn(env: Env, who: Whoever, spaces: readonly string[]) {
  const rows = await among<{ space_id: string; bookmarks: string }>(
    env,
    spaces,
    `select space_id, bookmarks from space_bookmarks
      where holder = ?2 and space_id in (select value from json_each(?1))`,
    holderOf(who),
  )
  const raw = new Map(rows.map((row) => [row.space_id, row.bookmarks]))
  return { raw, list: (space: string, name: Name): Paths => READ[name](objectIn(raw.get(space))?.[name]) }
}
const byName = (path: string, page: Whose): Whose => (kindOfName(path) === 'url' ? page : 'everybody')
export async function listsOf(env: Env, who: Whoever, spaces: readonly Listing[]): Promise<Lists[]> {
  const ids = spaces.map((one) => one.id)
  const shared = spaces.map((space) => NAMES.map((name) => ({ id: space.id, name, held: sharedIn(space, name) })))
  const places = shared.flat().flatMap(({ id, held }) => pathsOf(held).map((path): Place => [id, path]))
  const [own, whose] = [await ownIn(env, who, ids), await whoseAt(env, whoIs(who), places)]
  const seen = ({ id, name, held }: { id: string; name: Name; held: Paths }) =>
    together(
      only(held, (path) => (whose(id, path) ?? byName(path, 'another')) !== 'another'),
      own.list(id, name),
    )
  return shared.map((lists) => Object.fromEntries(lists.map((one) => [one.name, seen(one)])) as unknown as Lists)
}
export async function writeLists(
  env: Env,
  who: Whoever,
  space: Listing,
  sent: Partial<Lists>,
  was: unknown,
  lines: readonly Done[] = [],
): Promise<'same' | 'own' | 'shared' | 'stale'> {
  const names = NAMES.filter((name) => sent[name])
  const own = await ownIn(env, who, [space.id])
  const lists = names.map((name) => ({
    now: sent[name] ?? {},
    held: sharedIn(space, name),
    kept: new Set(pathsOf(own.list(space.id, name))),
  }))
  const places = lists.flatMap(({ now, held }) => [...pathsOf(now), ...pathsOf(held)])
  const whose = await whoseAt(
    env,
    whoIs(who),
    places.map((path): Place => [space.id, path]),
  )
  const of = (one: Whose) =>
    lists.map(({ now, kept }) =>
      only(now, (path) => (whose(space.id, path) ?? (kept.has(path) ? 'viewer' : byName(path, 'viewer'))) === one),
    )
  const [mine, open] = [of('viewer'), of('everybody')]
  const shared = lists.map(({ held }, at) =>
    together(
      only(held, (path) => (whose(space.id, path) ?? byName(path, 'another')) === 'another'),
      open[at] ?? {},
    ),
  )
  const sharedStands = names.every((_, at) => alike(shared[at], lists[at]?.held))
  const ownStands = names.every((name, at) => alike(mine[at], own.list(space.id, name)))
  if (sharedStands && ownStands) return 'same'
  const over = was !== undefined
  const [seen] = over ? await listsOf(env, who, [space]) : []
  if (over && !(isObject(was) && names.every((name) => alike(was[name], seen?.[name])))) return 'stale'
  const stands = `${names.map((name) => ` and ${name} = ?`).join('')} and coalesce(
    (select bookmarks from space_bookmarks where space_id = spaces.id and holder = ?), '') = ?`
  const write = env.DB.prepare(
    `update spaces set ${names.map((name) => `${name} = ?`).join(', ')}, ${stamped('?')}
      where id = ?${over ? stands : ''}`,
  ).bind(
    ...shared.map((held) => JSON.stringify(held)),
    now(),
    space.id,
    ...(over ? [...names.map((name) => space[name]), holderOf(who), own.raw.get(space.id) ?? ''] : []),
  )
  const keep = env.DB.prepare(
    `insert into space_bookmarks (space_id, holder, bookmarks, updated_at) select ?1, ?2, ?3, ?4 where changes() > 0
       on conflict (space_id, holder) do update set updated_at = excluded.updated_at, bookmarks = json_set(
         bookmarks, ${names.map((name) => `'$.${name}', json_extract(excluded.bookmarks, '$.${name}')`).join(', ')})`,
  ).bind(space.id, holderOf(who), JSON.stringify(Object.fromEntries(names.map((name, at) => [name, mine[at]]))), now())
  const done = await env.DB.batch([write, ...toldAfter(env, lines), ...(ownStands ? [] : [keep])])
  if (!done[0]?.meta.changes) return 'stale'
  return sharedStands ? 'own' : 'shared'
}
