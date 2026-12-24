import { foldName } from '@orden/markdown/links'

function closeness(label: string, needle: string): number {
  const folded = foldName(label.replace(/^[#^]/, ''))
  if (folded === needle) return 0
  if (folded.startsWith(needle)) return 1
  return folded.includes(needle) ? 2 : 3
}
export function bestShown<Row extends { label: string }>(rows: readonly Row[], needle: string, most: number): Row[] {
  if (!needle) return rows.slice(0, most)
  return rows
    .map((row, at) => ({ row, at, close: closeness(row.label, needle) }))
    .sort((one, other) => one.close - other.close || one.at - other.at)
    .slice(0, most)
    .map((one) => one.row)
}
