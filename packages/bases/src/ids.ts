import { escaped } from './plain'
import type { Row, Value } from './types'

export const idText = (prefix: string, number: number): string => (prefix ? `${prefix}-${number}` : String(number))
function numbersIn(prefix: string): (value: Value | undefined) => number | null {
  const pattern = prefix ? new RegExp(`^${escaped(prefix)}-(\\d+)$`, 'i') : /^(\d+)$/
  return (value) => {
    if (typeof value === 'number') return !prefix && Number.isInteger(value) ? value : null
    const found = typeof value === 'string' && pattern.exec(value.trim())?.[1]
    return found ? Number(found) : null
  }
}
export const idNumber = (value: Value | undefined, prefix: string): number | null => numbersIn(prefix)(value)
function nextNumber(rows: readonly Row[], property: string, prefix: string): number {
  const numberIn = numbersIn(prefix)
  const used = rows.map((row) => (row.kind === 'note' ? (numberIn(row.note[property]) ?? 0) : 0))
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
  let next = nextNumber(rows, property, prefix)
  const numberIn = numbersIn(prefix)
  const first = new Map<number, Row>()
  const twins: Row[] = []
  const without: Row[] = []
  for (const row of rows) {
    if (row.kind !== 'note') continue
    const number = numberIn(row.note[property])
    const held = number === null ? undefined : first.get(number)
    const later = held && byPath(held, row) > 0 ? held : row
    if (number === null) without.push(row)
    else if (later !== row || !held) first.set(number, row)
    if (held) twins.push(later)
  }
  const out = twins.sort(byPath).map((row) => ({ row, id: idText(prefix, next++) }))
  if (missing) for (const row of without.sort(older)) out.push({ row, id: idText(prefix, next++) })
  return out
}
