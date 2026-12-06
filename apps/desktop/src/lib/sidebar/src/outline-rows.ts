import type { Heading } from '../../documents/src/api'

export interface OutlineRow {
  index: number
  heading: Heading
  key: string
  path: string
  depth: number
  kids: boolean
  open: boolean
}
export const FOOTNOTES_KEY = 'footnotes'
export function headingKeys(headings: readonly Heading[]): string[] {
  const seen = new Map<string, number>()
  return headings.map(({ text }) => {
    const nth = seen.get(text) ?? 0
    seen.set(text, nth + 1)
    return `${text}\u0001${nth}`
  })
}
export function outlineRows(headings: readonly Heading[], folded: ReadonlySet<string>): OutlineRow[] {
  const keys = headingKeys(headings)
  const rows: OutlineRow[] = []
  const above: { level: number; index: number; shut: boolean }[] = []
  for (const [index, heading] of headings.entries()) {
    while (above.length && (above.at(-1)?.level ?? 0) >= heading.level) above.pop()
    const key = keys[index] ?? ''
    const kids = (headings[index + 1]?.level ?? 0) > heading.level
    const shut = kids && folded.has(key)
    if (!above.some((one) => one.shut)) {
      const path = [...above.map((one) => one.index), index].join('/')
      rows.push({ index, heading, key, path, depth: above.length, kids, open: !shut })
    }
    above.push({ level: heading.level, index, shut })
  }
  return rows
}
export function holderOf(rows: readonly OutlineRow[], current: number): number {
  if (current < 0) return -1
  let found = -1
  for (const row of rows) {
    if (row.index > current) break
    found = row.index
  }
  return found
}
export function foldable(headings: readonly Heading[]): string[] {
  const keys = headingKeys(headings)
  return keys.filter((_, index) => (headings[index + 1]?.level ?? 0) > (headings[index]?.level ?? 0))
}
export function foldedAll(headings: readonly Heading[], folded: ReadonlySet<string>): boolean {
  const all = foldable(headings)
  return all.length > 0 && all.every((key) => folded.has(key))
}
