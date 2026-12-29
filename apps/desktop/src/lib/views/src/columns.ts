import {
  bare,
  type Base,
  held,
  isButton,
  isNoteProperty,
  readButtons,
  readReverse,
  readsAsNumber,
  type Context,
  type Row,
  type SelectOption,
  type Value,
  isLink,
} from '@orden/bases'
import type { RowChange } from '../../rows/src/api'
import type { Holds, HoldsOf } from './filter-rows'

export type Editor = 'text' | 'number' | 'date' | 'checkbox' | 'list' | 'select' | 'button' | 'none'
export { bare, isNoteProperty }
const FILE_FIELDS = ['name', 'basename', 'folder', 'tags', 'mtime', 'ctime', 'size', 'space']
const FILE_UNLISTED = ['path', 'ext', 'links', 'embeds']
const FIELD_HOLDS = new Map<string, Holds>([
  ...[...FILE_FIELDS, ...FILE_UNLISTED].map((name): [string, Holds] => [`file.${name}`, 'other']),
  ['file.size', 'number'],
])
function defaultColumns(rows: readonly Row[]): string[] {
  const seen: string[] = []
  for (const row of rows) {
    for (const key of Object.keys(row.note)) {
      if (!seen.includes(key)) seen.push(key)
      if (seen.length >= 5) break
    }
    if (seen.length >= 5) break
  }
  return ['file.name', ...seen.map((key) => `note.${key}`)]
}
export function columnsOf(base: Base, at: number, rows: readonly Row[]): string[] {
  const view = base.views[at]
  if (view?.order.length) return [...new Set(view.order)]
  return defaultColumns(rows)
}
export const displayName = (base: Base, property: string): string | undefined =>
  (base.properties[property] ?? base.properties[bare(property)])?.displayName
export const optionsAt = (base: Base, property: string): SelectOption[] => {
  const written = base.orden.properties[bare(property)]?.options ?? []
  return written.filter((one, at) => written.findIndex((other) => other.value === one.value) === at)
}
export const optionAt = (base: Base | null, property: string | undefined, value: Value): SelectOption | undefined =>
  base && property ? optionsAt(base, property).find((one) => one.value === value) : undefined
function noteKind(key: string, rows: readonly Row[]): Editor {
  for (const row of rows) {
    const value = held(row.note, key)
    if (value === undefined || value === null) continue
    if (typeof value === 'boolean') return 'checkbox'
    if (typeof value === 'number') return 'number'
    if (Array.isArray(value)) return 'list'
    if (typeof value === 'object' && 'kind' in value && value.kind === 'date') return 'date'
    return 'text'
  }
  return 'text'
}
function noteHolds(base: Base, key: string, rows: readonly Row[]): Holds | undefined {
  const format = base.orden.properties[key]?.format ?? ''
  if (/^(number|percent|progress|currency)/.test(format)) return 'number'
  let link = false
  let other = false
  for (const row of rows) {
    const value = held(row.note, key)
    if (value === undefined || value === null) continue
    if (typeof value === 'boolean') return 'truth'
    if (typeof value === 'number') return 'number'
    if (isLink(value)) link = true
    else if (typeof value === 'string' || Array.isArray(value) || ('kind' in value && value.kind === 'date'))
      other = true
    else return undefined
  }
  return other ? 'other' : link ? 'link' : undefined
}
export function holdsOf(base: Base, rows: readonly Row[]): HoldsOf {
  const known = new Map<string, Holds | undefined>()
  return (property) => {
    if (known.has(property)) return known.get(property)
    const holds = property.startsWith('file.')
      ? FIELD_HOLDS.get(property)
      : isNoteProperty(property)
        ? noteHolds(base, bare(property), rows)
        : undefined
    known.set(property, holds)
    return holds
  }
}
export const holdsLists = (property: string, rows: readonly Row[]): boolean =>
  isNoteProperty(property) && rows.some((row) => Array.isArray(row.note[bare(property)]))
function holdsNumbers(base: Base, property: string, value: Value, rows: readonly Row[]): boolean {
  if (value !== null) return typeof value === 'number'
  if (holdsOf(base, rows)(property) === 'number') return true
  const kept = rows.flatMap((row) => held(row.note, bare(property)) ?? [])
  if (kept.length) return kept.some((one) => typeof one === 'number')
  const options = optionsAt(base, property)
  return options.length > 0 && options.every((one) => readsAsNumber(one.value))
}
export const optionWritten = (
  base: Base,
  property: string,
  value: Value,
  rows: readonly Row[],
  words: string,
): Value => (readsAsNumber(words) && holdsNumbers(base, property, value, rows) ? Number(words) : words)
export const keyWritten = (base: Base, property: string, key: Value, rows: readonly Row[]): Value =>
  typeof key === 'string' && isNoteProperty(property) ? optionWritten(base, property, null, rows, key) : key
export function valueAt(base: Base, rows: readonly Row[], property: string, key: Value): Value {
  if (!isNoteProperty(property) || key === null || key === '') return null
  if (typeof key === 'object' && !('kind' in key && (key.kind === 'date' || key.kind === 'link'))) return null
  const written = keyWritten(base, property, key, rows)
  return holdsLists(property, rows) ? [written] : written
}
export function typedAs(kind: Editor, said: string): Value | null {
  const words = said.trim()
  if (!words) return null
  if (kind === 'number') return Number.isFinite(Number(words)) ? Number(words) : words
  const [iso = words, time] = words.split(' ')
  return kind === 'date' ? { kind: 'date', iso, ...(time && { time }) } : words
}
export interface Place {
  property: string
  key: Value
}
export function valuesAt(base: Base, rows: readonly Row[], places: readonly Place[]): Record<string, Value> {
  return Object.fromEntries(
    places.flatMap(({ property, key }) => {
      const value = valueAt(base, rows, property, key)
      return value === null ? [] : [[bare(property), value]]
    }),
  )
}
export function editorOf(base: Base, property: string, rows: readonly Row[]): Editor {
  if (isButton(property)) return 'button'
  if (!isNoteProperty(property)) return 'none'
  if (base.orden.id?.property === bare(property)) return 'none'
  if (optionsAt(base, property).length) return 'select'
  return noteKind(bare(property), rows)
}
export const typedIn = (editor: Editor): boolean => !['none', 'button', 'checkbox'].includes(editor)
export const changeOf = (property: string, value: Value | null): RowChange | null =>
  isNoteProperty(property) ? { note: { [bare(property)]: value } } : null
export function knownProperties(base: Base, rows: readonly Row[]): string[] {
  const keys = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row.note)) keys.add(`note.${key}`)
    if (keys.size > 200) break
  }
  return [
    ...FILE_FIELDS.map((name) => `file.${name}`),
    ...[...keys].sort(),
    ...Object.keys(base.formulas).map((name) => `formula.${name}`),
    ...readButtons(base).map((button) => `button.${button.name}`),
  ]
}
export const noteKeys = (base: Base | null, rows: readonly Row[]): string[] =>
  base ? knownProperties(base, rows).filter(isNoteProperty).map(bare) : []
export const formatKey = (property: string): string =>
  property.startsWith('formula.') ? property.slice(8) : bare(property)
export const formatOf = (base: Base, property: string): string | undefined =>
  base.orden.properties[formatKey(property)]?.format
function holdsLink(value: Value | undefined): boolean {
  if (Array.isArray(value)) return value.some(holdsLink)
  return isLink(value)
}
export function relationsOf(rows: readonly Row[]): string[] {
  const keys = new Set<string>()
  for (const row of rows) {
    for (const [key, value] of Object.entries(row.note)) if (holdsLink(value)) keys.add(key)
  }
  return [...keys].sort().map((key) => `note.${key}`)
}
export interface ReverseOffer {
  property: string
  name: string
}
export function reverseOffers(
  base: Base,
  shown: readonly Row[],
  all: readonly Row[],
  context: Context,
): ReverseOffer[] {
  const keyOf = (root: string, path: string) => `${root}\n${path}`
  const here = new Set(shown.map((row) => keyOf(row.root, row.path)))
  const taken = new Set(Object.values(base.formulas).flatMap((source) => readReverse(source) ?? []))
  const found = new Map<string, string>()
  for (const row of all) {
    for (const [key, value] of Object.entries(row.note)) {
      if (found.has(key) || taken.has(key) || !holdsLink(value)) continue
      const targets = (Array.isArray(value) ? value : [value]).flatMap((one) => (isLink(one) ? [one.target] : []))
      const points = targets.some((target) => {
        const path = context.resolve?.(target, row)
        return path != null && here.has(keyOf(row.root, path))
      })
      if (points) found.set(key, row.file.folder.split('/').pop() ?? key)
    }
  }
  return [...found].map(([property, name]) => ({ property, name: name || property }))
}
