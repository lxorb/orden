import { type Context, Hono } from 'hono'
import {
  byteLength,
  type Env,
  isObject,
  NOT_AN_OBJECT,
  now,
  objectBody,
  type Reached,
  type Variables,
} from '../../../sync-server/src/api'
import { byOf, type Done, keepDone } from '../activity'
import {
  archivedOf,
  arrangedOf,
  excludedOf,
  fits,
  graphOf,
  iconsOf,
  isPlace,
  LONGEST_QUERY,
  MOST_ARCHIVED,
  MOST_ARRANGED,
  MOST_BYTES,
  MOST_DRESSED,
  MOST_EXCLUDED,
  MOST_GROUPS,
  readArchived,
  readTints,
  SORTS,
  tintsOf,
  writeColumn,
} from './columns'
import { atLeast, spaceOf } from './space'

type Asked = Context<{ Bindings: Env; Variables: Variables }>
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
export const setup = new Hono<{ Bindings: Env; Variables: Variables }>()
function column<T>(
  name: 'archived' | 'arranged' | 'excluded' | 'graph',
  wrong: (sent: unknown) => string | null,
  keep: (sent: unknown) => T,
  tooMuch: string,
  heard?: (context: Asked, before: Reached, kept: T) => Promise<void>,
) {
  setup.put(`/:id/${name}`, atLeast('write'), async (context) => {
    const body = await objectBody(context)
    if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
    const problem = wrong(body[name])
    if (problem) return context.json({ error: problem }, 400)
    const kept = keep(body[name])
    const written = JSON.stringify(kept)
    if (!fits(written, name)) return context.json({ error: tooMuch }, 413)
    await writeColumn(context.env, name, spaceOf(context).id, written)
    await heard?.(context, spaceOf(context), kept)
    return context.json({ [name]: kept })
  })
}
column('graph', wrongGraph, graphOf, 'that is more than a space keeps about its graph')
column('excluded', wrongList, excludedOf, 'that is more paths than a space leaves out')
column(
  'arranged',
  (sent) => wrongMap(sent, 'arranged', MOST_ARRANGED, `arranged holds at most ${MOST_ARRANGED} folders`),
  arrangedOf,
  'that is more arranged folders than a space holds',
)
column(
  'archived',
  (sent) => wrongMap(sent, 'archived', MOST_ARCHIVED, `a space keeps at most ${MOST_ARCHIVED} archived paths`),
  archivedOf,
  'that is more archived paths than a space holds',
  tellArchived,
)
async function tellArchived(context: Asked, space: Reached, after: Record<string, number>): Promise<void> {
  const before = readArchived(space.archived)
  const turned = [...new Set([...Object.keys(after), ...Object.keys(before)])].filter(
    (path) => Object.hasOwn(after, path) !== Object.hasOwn(before, path),
  )
  if (!turned.length) return
  const { results } = await context.env.DB.prepare(
    'select id, path from notes where space_id = ? and deleted = 0 and path in (select value from json_each(?))',
  )
    .bind(space.id, JSON.stringify(turned))
    .all<{ id: string; path: string }>()
  const by = byOf(context.get('who'))
  const done = results.map(({ id, path }): Done => {
    return { space: space.id, note: id, kind: Object.hasOwn(after, path) ? 'archived' : 'unarchived', by }
  })
  await keepDone(context.env, done)
}
setup.put('/:id/sort', atLeast('write'), async (context) => {
  const sort = (await objectBody(context))?.sort
  if (typeof sort !== 'string' || !SORTS.includes(sort)) {
    return context.json({ error: `sort is one of ${SORTS.join(', ')}` }, 400)
  }
  await writeColumn(context.env, 'sort', spaceOf(context).id, sort === 'name' ? '' : sort)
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
  const written = JSON.stringify(icons)
  const writtenTints = tints && JSON.stringify(tints)
  if (byteLength(written) + byteLength(writtenTints ?? '') > MOST_BYTES.icons) {
    return context.json({ error: 'that is more folder icons than a space holds' }, 413)
  }
  await context.env.DB.prepare(
    'update spaces set icons = ?1, tints = coalesce(?2, tints), updated_at = ?3 where id = ?4',
  )
    .bind(written, writtenTints, now(), space.id)
    .run()
  return context.json({ icons, tints: tints ?? readTints(space.tints) })
})
setup.put('/:id/vault', atLeast('write'), async (context) => {
  const { id } = spaceOf(context)
  const folder = (await objectBody(context))?.vault
  if (!isPlace(folder)) return context.json({ error: 'vault is the templates folder, or empty for none' }, 400)
  await context.env.DB.prepare(
    `update spaces set vault = ?1, updated_at = ?2
      where id = ?3 and (vault is null or (vault = '' and ?1 <> ''))`,
  )
    .bind(folder, now(), id)
    .run()
  const held = await context.env.DB.prepare('select vault from spaces where id = ?')
    .bind(id)
    .first<{ vault: string | null }>()
  return context.json({ vault: held?.vault ?? folder })
})
