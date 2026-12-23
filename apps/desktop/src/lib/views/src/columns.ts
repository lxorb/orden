import { deadlineField, startField } from '@orden/markdown/task-dates'
import {
  type Priority,
  readDuration,
  readTask,
  readTime,
  type TaskFields,
  WORD_BY_PRIORITY,
} from '@orden/markdown/task-line'
import {
  bare,
  type Base,
  held,
  isButton,
  readButtons,
  readReverse,
  readsAsNumber,
  type Context,
  type Row,
  type RowKinds,
  type SelectOption,
  type TaskChange,
  type TaskRow,
  type Value,
} from '@orden/bases'
import type { RowChange } from '../../rows/src/api'
import type { Holds, HoldsOf } from './filter-rows'
import { dayIn, isDurationValue, isLinkValue } from './values'

export type Editor =
  | 'text'
  | 'words'
  | 'number'
  | 'date'
  | 'time'
  | 'duration'
  | 'checkbox'
  | 'list'
  | 'priority'
  | 'status'
  | 'select'
  | 'button'
  | 'none'
export { bare }
export const isWhen = (property: string | undefined): boolean =>
  property === 'formula.when' || property === 'formula.ordenWhen'
export function isNoteProperty(property: string): boolean {
  return !/^(file|formula|task|this|button)\./.test(property)
}
const TASK_EDITORS: Partial<Record<string, Editor>> = Object.fromEntries([
  ['text', 'words'],
  ['status', 'status'],
  ['done', 'checkbox'],
  ['due', 'date'],
  ['scheduled', 'date'],
  ['start', 'date'],
  ['deadline', 'date'],
  ['time', 'time'],
  ['duration', 'duration'],
  ['priority', 'priority'],
  ['tags', 'list'],
  ['assignee', 'text'],
] satisfies [string, Editor][])
function defaultColumns(kinds: RowKinds, rows: readonly Row[]): string[] {
  if (kinds === 'tasks') return ['task.text', 'file.basename', 'task.due', 'task.priority']
  const seen: string[] = []
  for (const row of rows) {
    if (row.kind !== 'note') continue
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
  return defaultColumns(view?.orden.rows ?? 'notes', rows)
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
const TASK_OTHER = [
  'text',
  'status',
  'due',
  'scheduled',
  'start',
  'deadline',
  'time',
  'tags',
  'assignee',
  'section',
  'recurrence',
  'completed',
]
const FILE_OTHER = ['name', 'basename', 'path', 'folder', 'ext', 'tags', 'links', 'embeds', 'mtime', 'ctime', 'space']
const FIELD_HOLDS: Partial<Record<string, Holds>> = Object.fromEntries([
  ...TASK_OTHER.map((one): [string, Holds] => [`task.${one}`, 'other']),
  ['task.done', 'truth'],
  ['task.priority', 'number'],
  ['task.duration', 'number'],
  ...FILE_OTHER.map((one): [string, Holds] => [`file.${one}`, 'other']),
  ['file.size', 'number'],
] satisfies [string, Holds][])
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
    if (isLinkValue(value)) link = true
    else if (typeof value === 'string' || Array.isArray(value)) other = true
    else if (typeof value === 'object' && 'kind' in value && value.kind === 'date') other = true
    else return undefined
  }
  if (!link && !other) return undefined
  return link && !other ? 'link' : 'other'
}
export function holdsOf(base: Base, rows: readonly Row[]): HoldsOf {
  const known = new Map<string, Holds | undefined>()
  return (property) => {
    if (known.has(property)) return known.get(property)
    const holds =
      property.startsWith('task.') || property.startsWith('file.')
        ? FIELD_HOLDS[property]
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
  if (property.startsWith('task.')) return TASK_EDITORS[property.slice(5)] ?? 'none'
  if (isButton(property)) return 'button'
  if (!isNoteProperty(property)) return 'none'
  if (base.orden.id?.property === bare(property)) return 'none'
  if (optionsAt(base, property).length) return 'select'
  return noteKind(bare(property), rows)
}
export const typedIn = (editor: Editor): boolean => !['none', 'button', 'checkbox'].includes(editor)
export function changeOf(row: Row, property: string, value: Value | null): RowChange | null {
  if (property.startsWith('task.')) {
    if (row.kind !== 'task' || !row.task) return null
    const field = property.slice(5)
    if (!(field in TASK_EDITORS)) return null
    const task = taskChange(row.task, field, value)
    return task ? { task } : null
  }
  if (!isNoteProperty(property)) return null
  return { note: { [bare(property)]: value } }
}
const PRIORITIES: readonly Priority[] = [1, 2, 3, 4, 5, 6]
const PRIORITY_BY_WORD = new Map<string, Priority>([
  ...PRIORITIES.map((priority): [string, Priority] => [String(priority), priority]),
  ...PRIORITIES.map((priority): [string, Priority] => [WORD_BY_PRIORITY[priority], priority]),
  ['normal', 4],
])
const STATUS_BY_NAME: Partial<Record<string, string>> = {
  'to do': ' ',
  todo: ' ',
  doing: '/',
  done: 'x',
  cancelled: '-',
}
function priorityOf(value: Value): Priority | undefined {
  const said = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  return PRIORITY_BY_WORD.get(said.toLowerCase().replace(/^p(?=\d$)/, ''))
}
function statusOf(value: Value): string | undefined {
  if (typeof value !== 'string') return undefined
  const named = STATUS_BY_NAME[value.trim().toLowerCase()]
  if (named !== undefined) return named
  return value.length === 1 && readTask(`- [${value}] task`)?.status === value ? value : undefined
}
function minutesOf(value: Value): number | undefined {
  if (typeof value === 'number') return value >= 0 ? Math.round(value) : undefined
  if (isDurationValue(value)) return Math.round(value.ms / 60_000)
  return typeof value === 'string' ? (readDuration(value) ?? undefined) : undefined
}
export function statusChange(task: TaskFields, status: string): TaskChange | null {
  if (status === task.status) return null
  if (status.toLowerCase() === 'x') return task.done ? null : { done: true }
  if (status === ' ' && task.done) return { done: false }
  if (status === '-') return { cancelled: true, completed: null }
  return { status, completed: null, cancelledOn: null }
}
export function dateField(task: TaskRow, field: string): 'due' | 'scheduled' | 'start' | 'deadline' {
  if (field === 'start' || field === 'date') return startField(task, task.dueReads)
  if (field === 'deadline') return deadlineField(task, task.dueReads)
  return field === 'scheduled' ? 'scheduled' : 'due'
}
function dayChange(task: TaskRow, field: string, value: Value | null): TaskChange | null {
  const day = value === null ? null : dayIn(value)
  if (value !== null && day === null) return null
  return { [dateField(task, field)]: day }
}
function taskChange(task: TaskRow, field: string, value: Value | null): TaskChange | null {
  switch (field) {
    case 'status': {
      const status = statusOf(value)
      return status === undefined ? null : statusChange(task, status)
    }
    case 'done':
      return typeof value === 'boolean' ? { done: value } : null
    case 'due':
    case 'scheduled':
    case 'start':
    case 'deadline':
      return dayChange(task, field, value)
    case 'duration': {
      const duration = value === null ? null : minutesOf(value)
      return duration === undefined ? null : { duration }
    }
    case 'priority': {
      if (value === null) return { priority: null }
      const priority = priorityOf(value)
      return priority === undefined ? null : { priority }
    }
    case 'time': {
      if (value === null) return { time: null }
      const time = typeof value === 'string' ? readTime(value) : null
      return time ? { time: time.time, ...(time.zone ? { zone: time.zone } : {}) } : null
    }
    case 'tags':
      if (value === null) return { tags: [] }
      return Array.isArray(value)
        ? { tags: value.flatMap((one) => (typeof one === 'string' ? [one.replace(/^#/, '')] : [])) }
        : null
    case 'text':
      return typeof value === 'string' && value.trim() !== '' ? { text: value } : null
    case 'assignee':
      return value === null ? { assignee: null } : typeof value === 'string' ? { assignee: value } : null
    default:
      return null
  }
}
const TASK_FIELDS = [
  'task.text',
  'task.status',
  'task.due',
  'task.scheduled',
  'task.start',
  'task.deadline',
  'task.time',
  'task.duration',
  'task.priority',
  'task.tags',
  'task.assignee',
  'task.section',
  'task.recurrence',
  'task.completed',
]
const FILE_FIELDS = [
  'file.name',
  'file.basename',
  'file.folder',
  'file.tags',
  'file.mtime',
  'file.ctime',
  'file.size',
  'file.space',
]
export function knownProperties(base: Base, kinds: RowKinds, rows: readonly Row[]): string[] {
  const keys = new Set<string>()
  for (const row of rows) {
    if (kinds === 'tasks' && row.kind !== 'task') continue
    for (const key of Object.keys(row.note)) keys.add(`note.${key}`)
    if (keys.size > 200) break
  }
  return [
    ...(kinds === 'notes' ? [] : TASK_FIELDS),
    ...FILE_FIELDS,
    ...[...keys].sort(),
    ...Object.keys(base.formulas).map((name) => `formula.${name}`),
    ...readButtons(base).map((button) => `button.${button.name}`),
  ]
}
export const noteKeys = (base: Base | null, rows: readonly Row[]): string[] =>
  base ? knownProperties(base, 'notes', rows).filter(isNoteProperty).map(bare) : []
export function formatOf(base: Base, property: string): string | undefined {
  const key = property.startsWith('formula.') ? property.slice(8) : bare(property)
  return base.orden.properties[key]?.format
}
function holdsLink(value: Value | undefined): boolean {
  if (Array.isArray(value)) return value.some(holdsLink)
  return isLinkValue(value)
}
export function relationsOf(rows: readonly Row[]): string[] {
  const keys = new Set<string>()
  for (const row of rows) {
    if (row.kind !== 'note') continue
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
    if (row.kind !== 'note') continue
    for (const [key, value] of Object.entries(row.note)) {
      if (found.has(key) || taken.has(key) || !holdsLink(value)) continue
      const targets = (Array.isArray(value) ? value : [value]).flatMap((one) => (isLinkValue(one) ? [one.target] : []))
      const points = targets.some((target) => {
        const path = context.resolve?.(target, row)
        return path != null && here.has(keyOf(row.root, path))
      })
      if (points) found.set(key, row.file.folder.split('/').pop() ?? key)
    }
  }
  return [...found].map(([property, name]) => ({ property, name: name || property }))
}
