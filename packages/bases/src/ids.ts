import { escaped } from './plain'
import type { Row, Value } from './types'

export const idText = (prefix: string, number: number): string => (prefix ? `${prefix}-${number}` : String(number))
export function idNumber(value: Value | undefined, prefix: string): number | null {
  if (typeof value === 'number') return !prefix && Number.isInteger(value) ? value : null
  if (typeof value !== 'string') return null
  const pattern = prefix ? new RegExp(`^${escaped(prefix)}-(\\d+)$`, 'i') : /^(\d+)$/
  const found = pattern.exec(value.trim())?.[1]
  return found ? Number(found) : null
}
function nextNumber(rows: readonly Row[], property: string, prefix: string): number {
  const used = rows.map((row) => (row.kind === 'note' ? (idNumber(row.note[property], prefix) ?? 0) : 0))
  return used.reduce((most, one) => Math.max(most, one), 0) + 1
}
export const nextId = (rows: readonly Row[], property: string, prefix: string): string =>
  idText(prefix, nextNumber(rows, property, prefix))
const FORBIDDEN = '<>:"\\|?*'
function spelledAlike(path: string): string[] {
  const names = path
    .normalize('NFC')
    .split('/')
    .map((name) =>
      Array.from(name, (char) => (char < ' ' || FORBIDDEN.includes(char) ? '_' : char))
        .join('')
        .replace(/[. ]+$/, (tail) => '_'.repeat(tail.length))
        .toLowerCase(),
    )
  const last = names.length - 1
  names[last] = (names[last] ?? '').replace(/\.md$/, '')
  return names
}
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
function byPath(a: Row, b: Row): number {
  const one = spelledAlike(a.path)
  const other = spelledAlike(b.path)
  for (let at = 0; at < Math.min(one.length, other.length); at++) {
    const order = byCode(one[at] ?? '', other[at] ?? '')
    if (order) return order
  }
  return one.length - other.length || byCode(a.path, b.path)
}
const older = (a: Row, b: Row) => a.file.ctime - b.file.ctime || byPath(a, b)
export function idRepairs(
  rows: readonly Row[],
  property: string,
  prefix: string,
  missing = true,
): { row: Row; id: string }[] {
  const notes = rows.filter((row) => row.kind === 'note').sort(byPath)
  let next = nextNumber(notes, property, prefix)
  const seen = new Set<number>()
  const twins: Row[] = []
  const without: Row[] = []
  for (const row of notes) {
    const number = idNumber(row.note[property], prefix)
    if (number === null) without.push(row)
    else if (seen.has(number)) twins.push(row)
    else seen.add(number)
  }
  const out = twins.map((row) => ({ row, id: idText(prefix, next++) }))
  if (missing) for (const row of without.sort(older)) out.push({ row, id: idText(prefix, next++) })
  return out
}
