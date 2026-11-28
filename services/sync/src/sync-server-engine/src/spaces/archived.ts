import { LONGEST_PATH, objectIn, staysInside } from '../../../sync-server/src/api'
import { byOf, type Done, keepDone } from '../activity'
import { columnRoute } from './space'

const MOST = 1000
function kept(path: string, when: unknown): when is number {
  return (
    path.length > 0 &&
    path.length <= LONGEST_PATH &&
    staysInside(path) &&
    typeof when === 'number' &&
    Number.isSafeInteger(when) &&
    when !== 0
  )
}
function wrong(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'archived must be a map'
  if (Object.keys(value).length > MOST) return `a space keeps at most ${MOST} archived paths`
  return null
}
function archivedMap(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: [string, number][] = []
  for (const [path, when] of Object.entries(value)) {
    if (out.length >= MOST) break
    if (kept(path, when)) out.push([path, when])
  }
  return Object.fromEntries(out)
}
export function readArchived(raw: string): Record<string, number> {
  return archivedMap(objectIn(raw))
}
export const spaceArchived = columnRoute(
  'archived',
  wrong,
  archivedMap,
  'that is more archived paths than a space holds',
  async (context, space, kept) => {
    const before = new Set(Object.keys(readArchived(space.archived)))
    const after = new Set(Object.keys(kept as Record<string, number>))
    const turned = [
      ...[...after].filter((path) => !before.has(path)).map((path) => ({ path, kind: 'archived' as const })),
      ...[...before].filter((path) => !after.has(path)).map((path) => ({ path, kind: 'unarchived' as const })),
    ]
    if (!turned.length) return
    const { results } = await context.env.DB.prepare(
      'select id, path from notes where space_id = ? and deleted = 0 and path in (select value from json_each(?))',
    )
      .bind(space.id, JSON.stringify(turned.map((one) => one.path)))
      .all<{ id: string; path: string }>()
    const ids = new Map(results.map((row) => [row.path, row.id]))
    const by = byOf(context.get('who'))
    const done: Done[] = turned.flatMap(({ path, kind }) => {
      const note = ids.get(path)
      return note ? [{ space: space.id, note, kind, by }] : []
    })
    await keepDone(context.env, done)
  },
)
