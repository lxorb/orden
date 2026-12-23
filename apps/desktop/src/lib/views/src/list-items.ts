import { type Group, groupName, orderId, type Row, rowId } from '@orden/bases'

export const rowKey = (row: Row): string => `${row.space}:${rowId(row)}`
export function distinctKeys(): (row: Row, group: string) => string {
  const given = new Set<string>()
  return (row, group) => {
    let key = rowKey(row)
    while (given.has(key)) key += `\n${group}`
    given.add(key)
    return key
  }
}
interface Placed {
  id: string
  row?: Row
}
const nameOf = ({ id, row }: Placed): string => (row ? `${row.space}\n${orderId(row)}` : id)
export function placeOf(chosen: Placed, among: readonly Placed[], lines: readonly Placed[]): number {
  const name = nameOf(chosen)
  const at = lines.findIndex((line) => line.id === chosen.id)
  const there = lines[at] && nameOf(lines[at])
  if (there === name) return at
  const [first = -1, ...twins] = lines.flatMap((line, index) => (nameOf(line) === name ? [index] : []))
  if (first !== -1) return twins.length ? -1 : first
  return among.some((line) => nameOf(line) === there) ? -1 : at
}
export const everyRow = (groups: readonly Group[]): Row[] => [...new Set(groups.flatMap((group) => group.rows))]
export function laneKeys(groups: readonly Group[], order: readonly Group['key'][] = []): Group['key'][] {
  const seen = new Map<string, Group['key']>()
  for (const group of groups) for (const one of group.sub ?? []) seen.set(groupName(one.key), one.key)
  const ordered = order.filter((key) => seen.has(groupName(key)))
  const placed = new Set(ordered.map(groupName))
  return [...ordered, ...[...seen].filter(([name]) => !placed.has(name)).map(([, key]) => key)]
}
