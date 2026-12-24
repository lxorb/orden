import { stepped } from './list-keys'

export interface TreeRow {
  path: string
  folder: boolean
  open: boolean
}
export interface TreeStep {
  do: 'stand' | 'expand' | 'collapse'
  path: string
}
export const TREE_MOVES: readonly (readonly [string, string])[] = [
  ['tree.down', 'ArrowDown'],
  ['tree.up', 'ArrowUp'],
  ['tree.into', 'ArrowRight'],
  ['tree.out', 'ArrowLeft'],
]
function holds(folder: string, path: string): boolean {
  const one = folder.replace(/\\/g, '/').replace(/\/+$/, '')
  return path.replace(/\\/g, '/').startsWith(`${one}/`)
}
const stand = (row?: TreeRow): TreeStep | null => (row ? { do: 'stand', path: row.path } : null)
export function treeStep(key: string, rows: readonly TreeRow[], here: string | null): TreeStep | null {
  const at = here === null ? -1 : rows.findIndex((row) => row.path === here)
  const row = at < 0 ? undefined : rows[at]
  const moved = stepped(key, at < 0 ? null : at, rows.length)
  if (moved !== null) return stand(rows[moved])
  if (!row) return null
  if (key === 'ArrowRight') {
    if (!row.folder) return null
    if (!row.open) return { do: 'expand', path: row.path }
    const first = rows[at + 1]
    return first && holds(row.path, first.path) ? stand(first) : null
  }
  if (key === 'ArrowLeft') {
    if (row.folder && row.open) return { do: 'collapse', path: row.path }
    return stand(
      rows
        .slice(0, at)
        .reverse()
        .find((one) => holds(one.path, row.path)),
    )
  }
  return null
}
export function onTwist(event: Event): boolean {
  return event.target instanceof Element && event.target.closest('.twist') !== null
}
