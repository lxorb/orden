import {
  insertColumn,
  insertRow,
  moveColumn,
  moveRow,
  removeColumn,
  removeRow,
  setAlign,
  type Align,
  type TableModel,
} from './model'
import type { CellAddress } from './navigation'

export interface Focus {
  at: CellAddress
  offset: number
}
export interface Edit {
  next: TableModel
  focus: Focus | undefined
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
