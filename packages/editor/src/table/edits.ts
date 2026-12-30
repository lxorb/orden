import { same, type Align, type TableModel } from './model'
import { insertColumn, insertRow, moveColumn, moveRow, removeColumn, removeRow, setAlign } from './changed'
import type { CellAddress } from './navigation'

export interface Focus {
  at: CellAddress
  offset: number
  to?: number
}
export interface Edit {
  next: TableModel
  focus: Focus | undefined
}
type Lines = readonly (readonly string[])[]
function lineNow(was: Lines, now: Lines, index: number): number | null {
  const kept = (one: number, other: number) => same(was[one] ?? [], now[other] ?? [])
  const more = now.length - was.length
  const most = Math.min(was.length, now.length)
  let head = 0
  while (head < most && kept(head, head)) head++
  if (index < head) return index
  let end = was.length
  while (end > head && end + more > head && kept(end - 1, end - 1 + more)) end--
  if (index >= end) return index + more
  if (kept(index, index)) return index
  for (let at = head; at < end + more; at++) if (kept(index, at) && !kept(at, at)) return at
  return more === 0 ? index : null
}
function linesOf({ header, rows }: TableModel): { rows: Lines; columns: Lines } {
  const lines = [header, ...rows].map((cells) => cells.map((cell) => cell.trim()))
  return { rows: lines.slice(1), columns: header.map((_, column) => lines.map((cells) => cells[column] ?? '')) }
}
export function cellsNow(before: TableModel, after: TableModel): (at: CellAddress) => CellAddress | null {
  const was = linesOf(before)
  const now = linesOf(after)
  return (at) => {
    const row = at.row < 0 ? at.row : lineNow(was.rows, now.rows, at.row)
    const column = lineNow(was.columns, now.columns, at.column)
    if (row === null || column === null) return null
    return now.columns[column]?.[row + 1] === was.columns[at.column]?.[at.row + 1] ? { row, column } : null
  }
}
export const alignedColumn = (
  base: TableModel,
  column: number,
  align: NonNullable<Align>,
  focus: Focus | undefined,
): Edit => ({ next: setAlign(base, column, align === base.align[column] ? null : align), focus })
const afterRemoval = (index: number, removed: number, left: number): number =>
  Math.min(index > removed ? index - 1 : index, left - 1)
function afterMove(index: number, from: number, to: number): number {
  if (index === from) return to
  if (from < to && index > from && index <= to) return index - 1
  if (from > to && index >= to && index < from) return index + 1
  return index
}
const followed = (
  base: TableModel,
  next: TableModel,
  focused: Focus | undefined,
  land: (at: CellAddress) => Partial<CellAddress>,
): Edit => ({
  next,
  focus: focused && next !== base ? { ...focused, at: { ...focused.at, ...land(focused.at) } } : focused,
})
export const movedColumn = (base: TableModel, from: number, step: number, focused: Focus | undefined): Edit =>
  followed(base, moveColumn(base, from, from + step), focused, ({ column }) => ({
    column: afterMove(column, from, from + step),
  }))
export const insertedColumn = (base: TableModel, after: number): Edit => ({
  next: insertColumn(base, after + 1),
  focus: { at: { row: -1, column: after + 1 }, offset: 0 },
})
export function removedColumn(base: TableModel, removed: number, focused: Focus | undefined): Edit {
  const next = removeColumn(base, removed)
  return followed(base, next, focused, ({ column }) => ({ column: afterRemoval(column, removed, next.header.length) }))
}
export const movedRow = (base: TableModel, from: number, step: number, focused: Focus | undefined): Edit =>
  followed(base, moveRow(base, from, from + step), focused, ({ row }) => ({ row: afterMove(row, from, from + step) }))
export const insertedRow = (base: TableModel, after: number, column = 0): Edit => ({
  next: insertRow(base, after + 1),
  focus: { at: { row: after + 1, column }, offset: 0 },
})
export function removedRow(base: TableModel, removed: number, focused: Focus | undefined): Edit {
  const next = removeRow(base, removed)
  return followed(base, next, focused, ({ row }) => ({ row: afterRemoval(row, removed, next.rows.length) }))
}
