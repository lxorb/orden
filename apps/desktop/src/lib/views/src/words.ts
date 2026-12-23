import { type Base, groupName, held, placeOfKey, type Value } from '@orden/bases'
import { shownName } from '../../platform/src/api'
import { bare, displayName, isWhen } from './columns'
import { dayWords } from '@orden/editor/task-days'
import type { ChartKind, Measure } from './chart'
import { dayIn } from './values'

export const LAYOUTS = ['table', 'cards', 'kanban', 'timeline', 'chart', 'form'] as const
export type Layout = (typeof LAYOUTS)[number]
const LAYOUT_NAMES: Record<Layout, string> = {
  table: 'Table',
  cards: 'Cards',
  kanban: 'Board',
  timeline: 'Timeline',
  chart: 'Chart',
  form: 'Form',
}
export function layoutOf(type: string): Layout {
  if (type === 'board') return 'kanban'
  return LAYOUTS.find((one) => one === type) ?? 'table'
}
export const layoutName = (layout: Layout): string => LAYOUT_NAMES[layout]
const STATUS_NAMES: Record<string, string> = {
  ' ': 'To do',
  '/': 'Doing',
  x: 'Done',
  X: 'Done',
  '-': 'Cancelled',
}
const FIELD_NAMES: Record<string, string> = {
  'file.name': 'Name',
  'file.basename': 'Note',
  'file.path': 'Note',
  'file.folder': 'Under',
  'file.mtime': 'Modified',
  'file.ctime': 'Created',
  'file.size': 'Size',
  'file.tags': 'Tags',
  'file.space': 'Space',
  'task.text': 'Task',
  'task.status': 'Status',
  'task.done': 'Done',
  'task.due': 'Due',
  'task.date': 'Start date',
  'task.scheduled': 'Scheduled',
  'task.start': 'Start',
  'task.deadline': 'Deadline',
  'task.time': 'Time',
  'task.duration': 'Duration',
  'task.priority': 'Priority',
  'task.tags': 'Tags',
  'task.assignee': 'Assignee',
  'task.section': 'Section',
  'task.recurrence': 'Repeat',
  'task.completed': 'Done',
}
export function propertyName(property: string, base: Base | null = null): string {
  const given = base && displayName(base, property)
  if (given) return given
  return held(FIELD_NAMES, property) ?? bare(property).replace(/^(formula|button)\./, '')
}
export const propertyChoices = (base: Base | null, properties: readonly string[], now?: string) =>
  (!now || properties.includes(now) ? properties : [now, ...properties]).map((value) => ({
    value,
    label: propertyName(value, base),
  }))
const priorityName = (priority: number): string => `p${priority}`
export type NoteNames = ReadonlyMap<string, number>
const nameOf = (path: string) => shownName(path.split('/').pop() ?? path)
export function noteNames(keys: readonly Value[]): NoteNames {
  const counts = new Map<string, number>()
  for (const key of keys) {
    if (typeof key !== 'string') continue
    const name = nameOf(key)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return counts
}
export function groupLabel(property: string | undefined, value: Value, today: string, names?: NoteNames): string {
  if (property === 'formula.overdue') return value === true ? 'Overdue' : 'Today'
  if (value === 'overdue') return 'Overdue'
  if (isWhen(property)) {
    if (value === 'today') return 'Today'
    if (value === 'tomorrow') return 'Tomorrow'
    if (value === 'later') return 'Later'
    if (value === null || value === '') return 'No date'
  }
  if (value === null || value === '') return 'None'
  if (property === 'task.status' && typeof value === 'string') return held(STATUS_NAMES, value) ?? value
  if (property === 'task.priority' && typeof value === 'number') return priorityName(value)
  if (typeof value === 'boolean') return value ? '✓' : '–'
  if ((property === 'file.path' || property === 'file.basename') && typeof value === 'string')
    return noteLabel(value, names)
  const day = dayIn(value)
  if (day !== null && (typeof value !== 'string' || value.length === 10)) return dayWords(day, today)
  return groupName(value)
}
function noteLabel(key: string, names: NoteNames | undefined): string {
  const { space, path } = placeOfKey(key)
  const name = nameOf(path)
  if ((names?.get(name) ?? 0) < 2) return name
  const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null
  if (space === null) return `${name} (${folder ?? '/'})`
  return `${name} (${folder === null ? space : `${space}/${folder}`})`
}
const CHART_NAMES: Record<ChartKind, string> = {
  bar: 'Bars',
  hbar: 'Bars across',
  line: 'Line',
  donut: 'Donut',
  number: 'A number',
}
export const chartName = (kind: ChartKind): string => CHART_NAMES[kind]
const MEASURE_NAMES: Record<Measure, string> = {
  count: 'Count',
  sum: 'Sum',
  average: 'Average',
  earliest: 'Earliest',
  latest: 'Latest',
}
export const measureName = (measure: Measure): string => MEASURE_NAMES[measure]
const SUMMARY_NAMES: Record<string, string> = {
  Average: 'Average',
  Min: 'Min',
  Max: 'Max',
  Sum: 'Sum',
  Range: 'Range',
  Median: 'Median',
  Stddev: 'Stddev',
  Earliest: 'Earliest',
  Latest: 'Latest',
  Checked: 'Ticked',
  Unchecked: 'Not ticked',
  Empty: 'Without a value',
  Filled: 'With a value',
  Unique: 'Unique',
}
export const summaryName = (name: string): string => held(SUMMARY_NAMES, name) ?? name
