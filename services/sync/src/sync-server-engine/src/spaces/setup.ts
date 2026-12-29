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
  fits,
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
async function keptOver(
  context: Asked,
  was: unknown,
  written: Parameters<typeof writeColumns>[2],
  seen: (space: Reached) => Record<string, unknown>,
): Promise<Response | null> {
  const space = spaceOf(context)
  if (was === undefined) {
    await writeColumns(context.env, space, written)
    return null
  }
  const based = isBasedOn(was, seen(space), Object.keys(written))
  if (based && (await writeColumns(context.env, space, written, true))) return null
  const now = await context.env.DB.prepare('select * from spaces where id = ?').bind(space.id).first<Reached>()
  return context.json({ error: CHANGED_SINCE, ...seen(now ?? space) }, 409)
}
export const setup = new Hono<App>()
function column<T>(
  name: 'arranged' | 'graph',
  wrong: (sent: unknown) => string | null,
  keep: (sent: unknown) => T,
  read: (raw: string) => T,
  tooMuch: string,
  settledIn?: (context: Asked, kept: T, held: T) => Promise<T>,
) {
  setup.put(`/:id/${name}`, atLeast('write'), async (context) => {
    const body = await objectBody(context)
    if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
    const problem = wrong(body[name])
    if (problem) return context.json({ error: problem }, 400)
    const kept = keep(body[name])
    if (!fits(JSON.stringify(kept), name)) return context.json({ error: tooMuch }, 413)
    const held = read(spaceOf(context)[name])
    const settled = settledIn ? await settledIn(context, kept, held) : kept
    if (settled === held) {
      context.set('changed', NOTHING)
      return context.json({ [name]: kept })
    }
    const written = JSON.stringify(settled)
    const seen = (space: Reached) => ({ [name]: read(space[name]) })
    return (await keptOver(context, body.was, { [name]: written }, seen)) ?? context.json({ [name]: kept })
  })
}
column('graph', wrongGraph, graphOf, readGraph, 'that is more than a space keeps about its graph')
column(
  'arranged',
  (sent) => wrongMap(sent, 'arranged', MOST_ARRANGED, `arranged holds at most ${MOST_ARRANGED} folders`),
  arrangedOf,
  readArranged,
  'that is more arranged folders than a space holds',
  (context, sent, held) => asRows(context.env, spaceOf(context), sent, held),
)
async function changedSince(context: Asked, was: unknown, sent: Partial<Lists>, lines?: readonly Done[]) {
  const [who, space] = [context.get('who'), spaceOf(context)]
  const wrote = await writeLists(context.env, who, space, sent, was, lines)
  if (wrote === 'same') context.set('changed', NOTHING)
  if (wrote === 'own') context.set('changed', MINE)
  if (wrote !== 'stale') return null
  const now = await context.env.DB.prepare('select * from spaces where id = ?').bind(space.id).first<Reached>()
  const [held] = await listsOf(context.env, who, [now ?? space])
  const seen = Object.entries(held ?? {}).filter(([name]) => name in sent)
  return context.json({ error: CHANGED_SINCE, ...Object.fromEntries(seen) }, 409)
}
function list<Name extends 'archived' | 'excluded'>(
  name: Name,
  wrong: (sent: unknown) => string | null,
  keep: (sent: unknown) => Lists[Name],
  tooMuch: string,
  linesFor?: (context: Asked, kept: Lists[Name]) => Promise<Done[]>,
) {
  setup.put(`/:id/${name}`, atLeast('write'), async (context) => {
    const body = await objectBody(context)
    if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
    const problem = wrong(body[name])
    if (problem) return context.json({ error: problem }, 400)
    const kept = keep(body[name])
    if (!fits(JSON.stringify(kept), name)) return context.json({ error: tooMuch }, 413)
    const lines = await linesFor?.(context, kept)
    return (await changedSince(context, body.was, { [name]: kept }, lines)) ?? context.json({ [name]: kept })
  })
}
list('excluded', wrongList, excludedOf, 'that is more paths than a space leaves out')
list(
  'archived',
  (sent) => wrongMap(sent, 'archived', MOST_ARCHIVED, `a space keeps at most ${MOST_ARCHIVED} archived paths`),
  archivedOf,
  'that is more archived paths than a space holds',
  archivedLines,
)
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
setup.put('/:id/icons', atLeast('write'), async (context) => {
  const space = spaceOf(context)
  const body = await objectBody(context)
  if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
  const wrong = (called: string) =>
    wrongMap(body[called], called, MOST_DRESSED, `${called} holds at most ${MOST_DRESSED} folders`)
  const problem = wrong('icons') ?? (body.tints === undefined ? null : wrong('tints'))
  if (problem) return context.json({ error: problem }, 400)
  const icons = iconsOf(body.icons)
  const tints = body.tints === undefined ? null : tintsOf(body.tints)
  if (byteLength(JSON.stringify(icons)) + byteLength(JSON.stringify(tints ?? {})) > MOST_BYTES.icons) {
    return context.json({ error: 'that is more folder icons than a space holds' }, 413)
  }
  const refused = await changedSince(context, body.was, { icons, ...(tints && { tints }) })
  if (refused) return refused
  return context.json({ icons, tints: tints ?? (await listsOf(context.env, context.get('who'), [space]))[0]?.tints })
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
