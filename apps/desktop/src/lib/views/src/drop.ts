import { groupName, held, type Row, type Value } from '@orden/bases'
import type { RowChange } from '../../rows/src/api'
import { bare, isNoteProperty } from './columns'

export function dropInto(property: string, key: Value, row: Row, from: Value = null): RowChange | null {
  if (!isNoteProperty(property)) return null
  const name = bare(property)
  const now = held(row.note, name) ?? null
  const next = Array.isArray(now) ? swapped(now, key, from) : key
  if (JSON.stringify(now) === JSON.stringify(next)) return null
  return { note: { [name]: next } }
}
function swapped(now: readonly Value[], key: Value, from: Value): Value {
  if (Array.isArray(key)) return key
  if (Array.isArray(from)) return key === null ? null : [key]
  const named = (one: Value) => (one === null ? '' : groupName(one))
  if (named(from) === named(key)) return [...now]
  const kept = named(from) === '' ? [...now] : now.filter((one) => named(one) !== named(from))
  if (key === null || named(key) === '') return kept.length ? kept : null
  return kept.some((one) => named(one) === named(key)) ? kept : [...kept, key]
}
export const inOne = (one: RowChange | null, other: RowChange | null): RowChange | null =>
  one && other ? { note: { ...one.note, ...other.note } } : (one ?? other)
