import { type Base, type CardSize, type Group, groupName, type Row, type Value } from '@orden/bases'
import { isNoteProperty, isWhen, optionAt } from './columns'
import { rowKey } from './list-items'
import { dayIn, isDateValue } from './values'

const DEFAULT_SIZE: CardSize = 'medium'
export const CARD_SIZES: readonly CardSize[] = ['small', 'medium', 'large']
export const sizeOf = (size: CardSize | undefined, notes: boolean): CardSize => size ?? (notes ? DEFAULT_SIZE : 'small')
const LINES: Record<CardSize, { title: number; props: number }> = {
  small: { title: 1, props: 1 },
  medium: { title: 2, props: 2 },
  large: { title: 3, props: 3 },
}
const TITLE_LINE = 19
const PROP_LINE = 20
const PAD = 16
const GAP = 6
export function cardLines(size: CardSize, shown: number, extra: boolean): { title: number; props: number } {
  const room = LINES[size]
  return { title: room.title, props: Math.min(room.props, shown + (extra && !shown ? 1 : 0)) }
}
export function cardHeight(lines: { title: number; props: number }, touch: boolean): number {
  const props = lines.props ? 4 + lines.props * PROP_LINE : 0
  return PAD + lines.title * TITLE_LINE + props + 2 + GAP + (touch ? 12 : 0)
}
export const cardProperties = (
  columns: readonly string[],
  groupBy: string | undefined,
  sub: string | undefined,
): string[] => columns.filter((one) => one !== 'task.text' && one !== 'file.name' && one !== groupBy && one !== sub)
export function checklists(rows: readonly Row[]): Map<string, { done: number; total: number }> {
  const out = new Map<string, { done: number; total: number }>()
  for (const row of rows) {
    if (row.kind !== 'task' || !row.task || row.task.cancelled) continue
    const key = noteKey(row)
    const was = out.get(key) ?? { done: 0, total: 0 }
    out.set(key, { done: was.done + (row.task.done ? 1 : 0), total: was.total + 1 })
  }
  return out
}
export const noteKey = (row: Pick<Row, 'root' | 'path'>): string => `${row.root}\n${row.path}`
export function isDoneGroup(base: Base | null, property: string | undefined, key: Value): boolean {
  if (property === 'task.status') return typeof key === 'string' && key.toLowerCase() === 'x'
  if (property === 'task.done') return key === true
  return optionAt(base, property, key)?.group === 'done'
}
export function droppableBy(property: string | undefined, rows: 'notes' | 'tasks' | 'both'): boolean {
  if (property === undefined) return false
  if (/^task\.(status|done|priority|due|date|scheduled|start|deadline|assignee|section|tags)$/.test(property))
    return true
  if (property === 'formula.overdue' || property === 'formula.day' || isWhen(property)) return true
  if (property === 'file.path' || property === 'file.basename') return rows !== 'notes'
  return isNoteProperty(property)
}
export interface Cell {
  key: Value | undefined
  lane?: Value | undefined
}
export interface Pending {
  row: Row
  from: Cell
  to: Cell
  index: number
}
export const nameOf = (key: Value | undefined): string | null => (key === undefined ? null : groupName(key))
const without = (rows: readonly Row[], row: Row) => rows.filter((one) => rowKey(one) !== rowKey(row))
const leaving = (group: Group, row: Row): Group => ({ ...group, rows: without(group.rows, row) })
function into(rows: readonly Row[], row: Row, index: number): Row[] {
  const out = without(rows, row)
  out.splice(index, 0, row)
  return out
}
function moved(groups: readonly Group[], { row, from, to, index }: Pending): Group[] {
  const lane = nameOf(to.lane)
  const left = nameOf(from.lane)
  return groups.map((group) => {
    const name = groupName(group.key)
    const lands = name === nameOf(to.key)
    if (!lands && name !== nameOf(from.key)) return group
    const rows = without(group.rows, row)
    if (!lands) return { ...group, rows, ...(group.sub && { sub: group.sub.map((one) => leaving(one, row)) }) }
    if (to.lane === undefined || !group.sub) return { ...group, rows: into(rows, row, index) }
    const known = group.sub.find((one) => groupName(one.key) === lane)
    const among = into(known?.rows ?? [], row, index)
    const at = among.indexOf(row)
    const [before, after] = [among[at - 1], among[at + 1]]
    const placeOf = (one: Row) => rows.findIndex((other) => rowKey(other) === rowKey(one))
    const place = after ? placeOf(after) : before ? placeOf(before) + 1 : rows.length
    const sub = (known ? group.sub : [...group.sub, { key: to.lane, rows: [], summaries: {} }]).map((one) => {
      const here = groupName(one.key)
      if (here === lane) return { ...one, rows: among }
      return left === null || here === left ? leaving(one, row) : one
    })
    return { ...group, rows: into(rows, row, place), sub }
  })
}
export const withPending = (groups: readonly Group[], pending: readonly Pending[]): readonly Group[] =>
  pending.reduce(moved, groups)
type BoardKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End'
interface CardPlace {
  lane: number
  column: number
  index: number
}
export function nextCard(counts: readonly (readonly number[])[], at: CardPlace, key: BoardKey): CardPlace | null {
  const cards = (lane: number, column = at.column) => counts[lane]?.[column] ?? 0
  const last = cards(at.lane) - 1
  if (key === 'Home' || key === 'End') return last < 0 ? null : { ...at, index: key === 'Home' ? 0 : last }
  const step = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const column = at.column + step
    if (counts[at.lane]?.[column] === undefined) return null
    return { ...at, column, index: Math.min(at.index, Math.max(0, cards(at.lane, column) - 1)) }
  }
  const index = at.index + step
  if (index >= 0 && index <= last) return { ...at, index }
  for (let lane = at.lane + step; lane >= 0 && lane < counts.length; lane += step)
    if (cards(lane)) return { ...at, lane, index: step < 0 ? cards(lane) - 1 : 0 }
  return null
}
export function orderAfter(ids: readonly string[], id: string, index: number): string[] {
  const order = ids.filter((one) => one !== id)
  order.splice(Math.min(index, order.length), 0, id)
  return order
}
export const indexWithout = (index: number, was: number): number => (was !== -1 && was < index ? index - 1 : index)
const someOf = <T>(values: readonly T[], most: number): { shown: T[]; more: number } => ({
  shown: values.slice(0, most),
  more: Math.max(0, values.length - most),
})
export type CardLine =
  | { kind: 'pills'; pills: { text: string; tone: string | null }[]; more: number }
  | { kind: 'words'; text: string; late: boolean }
const MOST_PILLS = 2
export function cardLine(
  value: Value,
  options: (value: string) => string | null | undefined,
  words: (value: Value) => string,
  today: string,
  done: boolean,
): CardLine | null {
  if (value === null || value === '') return null
  if (Array.isArray(value)) {
    const members = value.filter((one) => one !== null && words(one) !== '')
    if (!members.length) return null
    const { shown, more } = someOf(members, MOST_PILLS)
    return {
      kind: 'pills',
      pills: shown.map((one) => ({
        text: words(one),
        tone: typeof one === 'string' ? (options(one) ?? null) : null,
      })),
      more,
    }
  }
  if (typeof value === 'string') {
    const tone = options(value)
    if (tone !== undefined) return { kind: 'pills', pills: [{ text: value, tone }], more: 0 }
  }
  const text = words(value)
  if (!text) return null
  const late = !done && isDateValue(value) && (dayIn(value) ?? '') < today
  return { kind: 'words', text, late }
}
