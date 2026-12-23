import {
  type Base,
  type Context,
  held,
  idNumber,
  idText,
  inBase,
  type Row,
  type SelectOption,
  type Value,
} from '@orden/bases'
import type { RowChange } from '../../rows/src/api'
import { bare, optionWritten } from './columns'

function wordsIn(value: Value | undefined): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : []
  if (typeof value === 'number' || typeof value === 'boolean') return [String(value)]
  if (Array.isArray(value)) return value.flatMap(wordsIn)
  return []
}
export function valuesOf(rows: readonly Row[], property: string, most = 50): string[] {
  const key = bare(property)
  const seen: string[] = []
  for (const row of rows) {
    if (row.kind !== 'note') continue
    for (const one of wordsIn(row.note[key])) {
      if (!seen.includes(one)) seen.push(one)
      if (seen.length >= most) return seen
    }
  }
  return seen
}
const TONES = ['1', '2', '3', '4', '5', '6']
export const optionsFor = (values: readonly string[]): SelectOption[] =>
  values.map((value, at) => ({ value, tone: TONES[at % TONES.length] ?? '1' }))
function replacedIn(base: Base, row: Row, property: string, from: string, to: string | null): RowChange | null {
  const key = bare(property)
  const value = held(row.note, key)
  const says = (words: string) => (one: Value | undefined) => wordsIn(one).includes(words)
  const was = says(from)
  if (value === undefined || !(Array.isArray(value) ? value.some(was) : was(value))) return null
  if (to === null) {
    const kept = Array.isArray(value) ? value.filter((one) => !was(one)) : []
    return { note: { [key]: kept.length ? kept : null } }
  }
  const said = (one: Value) => (was(one) ? optionWritten(base, property, one, [row], to) : one)
  if (!Array.isArray(value)) return { note: { [key]: said(value) } }
  const next = value.map(said)
  return { note: { [key]: next.filter((one, at) => !says(to)(one) || next.findIndex(says(to)) === at) } }
}
export function replacedInBase(
  base: Base,
  rows: readonly Row[],
  context: Context,
  property: string,
  from: string,
  to: string | null,
): { row: Row; change: RowChange }[] {
  return rows.flatMap((row) => {
    if (!inBase(base, row, context)) return []
    const change = replacedIn(base, row, property, from, to)
    return change ? [{ row, change }] : []
  })
}
export function reprefixed(
  rows: readonly Row[],
  property: string,
  from: string,
  to: string,
): { row: Row; change: RowChange }[] {
  return rows.flatMap((row) => {
    const number = idNumber(row.note[property], from)
    return number === null ? [] : [{ row, change: { note: { [property]: idText(to, number) } } }]
  })
}
