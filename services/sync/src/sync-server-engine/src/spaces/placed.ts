import { byPosition } from '@orden/sync-core'
import { type Env, type Space, webNoteIn } from '../../../sync-server/src/api'
import { preparedSpace } from '../sync2/prepare'
import { arrangedOf, fits, isBasedOn } from './columns'

type Orders = Record<string, string[]>
interface Row {
  folder: string
  id: string
  name: string
  pos: string | null
  web: number
}
const rowsIn = (table: 'folders' | 'notes', parent: string, web: string) =>
  `select coalesce(at.path, '') as folder, t.id, t.name, t.pos, ${web} as web from ${table} t left join at on at.id = t.${parent}
    where t.space_id = ?1 and t.deleted = 0 and (t.${parent} is null or at.id is not null)
      and (t.pos is not null or coalesce(at.path, '') in (select value from json_each(?2)))`
const ROWS = `with recursive at(id, path) as (
  select id, name from folders where space_id = ?1 and deleted = 0 and parent_id is null
  union all
  select f.id, at.path || '/' || f.name from folders f join at on f.parent_id = at.id
   where f.space_id = ?1 and f.deleted = 0)
  ${rowsIn('folders', 'parent_id', '0')} union all ${rowsIn('notes', 'folder_id', webNoteIn('t'))} order by folder`
export async function asRows(env: Env, space: Space, sent: Orders, held: Orders): Promise<Orders> {
  await preparedSpace(env, space)
  const { results } = await env.DB.prepare(ROWS)
    .bind(space.id, JSON.stringify(Object.keys(sent)))
    .all<Row>()
  const [placed, free] = [new Map<string, Row[]>(), new Map<string, Row[]>()]
  for (const row of results) if (row.pos !== null) placed.set(row.folder, [])
  for (const row of results) {
    const all = placed.get(row.folder) ?? free.get(row.folder) ?? []
    if (!placed.has(row.folder)) free.set(row.folder, all)
    if (!row.web) all.push(row)
  }
  const settled = arrangedOf(
    Object.fromEntries([
      ...[...placed].map(([folder, rows]) => [folder, inPlace(rows)] as const),
      ...[...free].map(([folder, rows]) => [folder, among(rows, sent[folder])] as const),
    ]),
  )
  const stands = isBasedOn({ settled }, { settled: held }) || !fits(JSON.stringify(settled), 'arranged')
  return stands ? held : settled
}
const inPlace = (rows: readonly Row[]): string[] =>
  rows
    .flatMap(({ id, name, pos }) => (pos === null ? [] : [{ id, name, pos }]))
    .sort(byPosition)
    .map((row) => row.name)
function among(rows: readonly Row[], sent: readonly string[] = []): string[] {
  const names = new Set(rows.map((row) => row.name))
  return sent.filter((name) => names.has(name))
}
