import { type Context, Hono } from 'hono'
import {
  byteLength,
  type App,
  isObject,
  keptFrom,
  NOT_AN_OBJECT,
  now,
  objectBody,
  type Reached,
  whoIs,
} from '../../../sync-server/src/api'
import type { Done } from '../activity'
import {
  archivedOf,
  arrangedOf,
  CHANGED_SINCE,
  excludedOf,
  graphOf,
  iconsOf,
  isBasedOn,
  isPlace,
  LONGEST_QUERY,
  MOST_ARCHIVED,
  MOST_ARRANGED,
  MOST_BYTES,
  MOST_DRESSED,
  MOST_EXCLUDED,
  MOST_GROUPS,
  readArranged,
  readGraph,
  SORTS,
  stamped,
  tintsOf,
  writeColumns,
} from './columns'
import { MINE, NOTHING } from '../hub/told'
import { type Bookmark, keptBookmarks, writeBookmarks, wrongBookmarks } from './bookmarks'
import { type Lists, listsOf, writeLists } from './lists'
import { asRows } from './placed'
import { atLeast, spaceOf } from './space'

type Asked = Context<App>
function wrongMap(sent: unknown, called: string, most: number, tooMany: string): string | null {
  if (!isObject(sent)) return `${called} must be a map`
  return Object.keys(sent).length > most ? tooMany : null
}
function wrongGraph(sent: unknown): string | null {
  if (!isObject(sent)) return 'graph must be an object'
  if (typeof sent.filter === 'string' && sent.filter.length > LONGEST_QUERY) {
    return `a filter is at most ${LONGEST_QUERY} characters`
  }
  if (Array.isArray(sent.groups) && sent.groups.length > MOST_GROUPS) {
    return `a space colours at most ${MOST_GROUPS} groups`
  }
  return null
}
function wrongList(sent: unknown): string | null {
  if (!Array.isArray(sent)) return 'excluded must be a list'
  return sent.length > MOST_EXCLUDED ? `a space leaves out at most ${MOST_EXCLUDED} paths` : null
}
const fresh = async (context: Asked): Promise<Reached> => {
  const { id } = spaceOf(context)
  return (
    (await context.env.DB.prepare('select * from spaces where id = ?').bind(id).first<Reached>()) ?? spaceOf(context)
  )
}
export const setup = new Hono<App>()
interface Fields extends Lists {
  arranged: ReturnType<typeof arrangedOf>
  graph: ReturnType<typeof graphOf>
  bookmarks: Bookmark[]
}
type Kept<Name extends keyof Fields> = Pick<Fields, Name> & Partial<Lists>
function field<Name extends keyof Fields & keyof typeof MOST_BYTES>(
  name: Name,
  wrong: (sent: unknown, body: Record<string, unknown>) => string | null,
  keep: (sent: unknown) => Fields[Name],
  tooMuch: string,
  write: (context: Asked, kept: Kept<Name>, was: unknown) => Promise<object | null>,
  more: (body: Record<string, unknown>) => Partial<Lists> = () => ({}),
  answer: (context: Asked, kept: Kept<Name>) => Promise<object> | object = (_, kept) => kept,
) {
  setup.put(`/:id/${name}`, atLeast(name === 'bookmarks' ? 'read' : 'write'), async (context) => {
    const body = await objectBody(context)
    if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
    const problem = wrong(body[name], body)
    if (problem) return context.json({ error: problem }, 400)
    const kept = { [name]: keep(body[name]), ...more(body) } as Kept<Name>
    const size = Object.values(kept).reduce((sum: number, one) => sum + byteLength(JSON.stringify(one)), 0)
    if (size > MOST_BYTES[name]) return context.json({ error: tooMuch }, 413)
    const stands = await write(context, kept, body.was)
    if (stands) return context.json({ error: CHANGED_SINCE, ...stands }, 409)
    return context.json(await answer(context, kept))
  })
}
const inColumn =
  <Name extends 'arranged' | 'graph', T>(
    name: Name,
    read: (raw: string) => T,
    settledIn = (_: Asked, kept: T, _held: T): Promise<T> | T => kept,
  ) =>
  async (context: Asked, kept: Record<Name, T>, was: unknown): Promise<object | null> => {
    const space = spaceOf(context)
    const held = read(space[name])
    const settled = await settledIn(context, kept[name], held)
    if (settled === held) {
      context.set('changed', NOTHING)
      return null
    }
    const over = was !== undefined
    const based = !over || isBasedOn(was, { [name]: held })
    if (based && ((await writeColumns(context.env, space, { [name]: JSON.stringify(settled) }, over)) || !over))
      return null
    return { [name]: read((await fresh(context))[name]) }
  }
async function inLists(
  context: Asked,
  sent: Partial<Lists>,
  was: unknown,
  lines?: readonly Done[],
): Promise<object | null> {
  const who = context.get('who')
  const wrote = await writeLists(context.env, who, spaceOf(context), sent, was, lines)
  if (wrote === 'same') context.set('changed', NOTHING)
  if (wrote === 'own') context.set('changed', MINE)
  if (wrote !== 'stale') return null
  const [held] = await listsOf(context.env, who, [await fresh(context)])
  return Object.fromEntries(Object.entries(held ?? {}).filter(([name]) => name in sent))
}
field('graph', wrongGraph, graphOf, 'that is more than a space keeps about its graph', inColumn('graph', readGraph))
field(
  'arranged',
  (sent) => wrongMap(sent, 'arranged', MOST_ARRANGED, `arranged holds at most ${MOST_ARRANGED} folders`),
  arrangedOf,
  'that is more arranged folders than a space holds',
  inColumn('arranged', readArranged, (context, sent, held) => asRows(context.env, spaceOf(context), sent, held)),
)
field('excluded', wrongList, excludedOf, 'that is more paths than a space leaves out', inLists)
field(
  'archived',
  (sent) => wrongMap(sent, 'archived', MOST_ARCHIVED, `a space keeps at most ${MOST_ARCHIVED} archived paths`),
  archivedOf,
  'that is more archived paths than a space holds',
  async (context, kept, was) => await inLists(context, kept, was, await archivedLines(context, kept.archived)),
)
const wrongLooks = (sent: unknown, called: string) =>
  wrongMap(sent, called, MOST_DRESSED, `${called} holds at most ${MOST_DRESSED} folders`)
field(
  'icons',
  (sent, { tints }) => wrongLooks(sent, 'icons') ?? (tints === undefined ? null : wrongLooks(tints, 'tints')),
  iconsOf,
  'that is more folder icons than a space holds',
  inLists,
  ({ tints }) => (tints === undefined ? {} : { tints: tintsOf(tints) }),
  async (context, kept) => {
    if (kept.tints) return kept
    const [held] = await listsOf(context.env, context.get('who'), [spaceOf(context)])
    return { tints: held?.tints, ...kept }
  },
)
field('bookmarks', wrongBookmarks, keptBookmarks, '', writeBookmarks)
async function archivedLines(context: Asked, after: Record<string, number>): Promise<Done[]> {
  const space = spaceOf(context)
  const [held] = await listsOf(context.env, context.get('who'), [space])
  const before = held?.archived ?? {}
  const turned = [...new Set([...Object.keys(after), ...Object.keys(before)])].filter(
    (path) => Object.hasOwn(after, path) !== Object.hasOwn(before, path),
  )
  const { results } = await context.env.DB.prepare(
    `select id, path from notes
      where space_id = ? and deleted = 0 and path in (select value from json_each(?)) and not ${keptFrom('notes', '?')}`,
  )
    .bind(space.id, JSON.stringify(turned), whoIs(context.get('who')))
    .all<{ id: string; path: string }>()
  const by = whoIs(context.get('who'))
  return results.map(({ id, path }): Done => {
    return { space: space.id, note: id, kind: Object.hasOwn(after, path) ? 'archived' : 'unarchived', by }
  })
}
setup.put('/:id/sort', atLeast('write'), async (context) => {
  const sort = (await objectBody(context))?.sort
  if (typeof sort !== 'string' || !SORTS.includes(sort)) {
    return context.json({ error: `sort is one of ${SORTS.join(', ')}` }, 400)
  }
  await writeColumns(context.env, spaceOf(context), { sort: sort === 'name' ? '' : sort })
  return context.json({ sort })
})
setup.put('/:id/vault', atLeast('write'), async (context) => {
  const { id } = spaceOf(context)
  const folder = (await objectBody(context))?.vault
  if (!isPlace(folder)) return context.json({ error: 'vault is the templates folder, or empty for none' }, 400)
  await context.env.DB.prepare(
    `update spaces set vault = ?1, ${stamped('?2')}
      where id = ?3 and (vault is null or (vault = '' and ?1 <> ''))`,
  )
    .bind(folder, now(), id)
    .run()
  const held = await context.env.DB.prepare('select vault from spaces where id = ?')
    .bind(id)
    .first<{ vault: string | null }>()
  return context.json({ vault: held?.vault ?? folder })
})
