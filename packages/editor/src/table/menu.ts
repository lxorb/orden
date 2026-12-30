import { onceLoaded, pressLoaded } from '@orden/contracts'
import { alignedColumn, type Edit, type Focus, insertedColumn, insertedRow, removedColumn, removedRow } from './edits'
import { type Align, type Order, type TableModel } from './model'
import { duplicateColumn, duplicateRow } from './changed'
import type { CellAddress } from './navigation'
import { type CellRange, columnRange, filled, rectOf, rowRange } from './range'

const sorting = onceLoaded(() => import('./sort'))
export type TableIcon =
  | 'row-above'
  | 'row-below'
  | 'column-left'
  | 'column-right'
  | 'align-left'
  | 'align-centre'
  | 'align-right'
  | 'sort-up'
  | 'sort-down'
  | 'duplicate'
  | 'clear'
  | 'delete'
interface TableItem {
  label: string
  icon: TableIcon
  run: () => void
  danger?: boolean
  checked?: boolean
  disabled?: boolean
}
export type TableEntry = TableItem | null
export interface TableAsk {
  model: TableModel
  at: CellAddress
  act: (make: (base: TableModel, at: CellAddress, on: Focus) => Edit, staysPicked?: boolean) => void
}
const cleared = (base: TableModel, range: CellRange): Edit => ({
  next: filled(base, rectOf(range), ''),
  focus: undefined,
})
const insertRows = ({ act, at }: TableAsk): TableEntry[] => [
  {
    label: 'Insert row above',
    icon: 'row-above',
    disabled: at.row < 0,
    run: () => act((base, { row }) => insertedRow(base, row - 1)),
  },
  { label: 'Insert row below', icon: 'row-below', run: () => act((base, { row }) => insertedRow(base, row)) },
]
const insertColumns = ({ act }: TableAsk): TableEntry[] => [
  {
    label: 'Insert column left',
    icon: 'column-left',
    run: () => act((base, { column }) => insertedColumn(base, column - 1)),
  },
  {
    label: 'Insert column right',
    icon: 'column-right',
    run: () => act((base, { column }) => insertedColumn(base, column)),
  },
]
function shaping({ act, at, model }: TableAsk): TableEntry[] {
  const side = (label: string, icon: TableIcon, to: NonNullable<Align>): TableEntry => ({
    label,
    icon,
    checked: model.align[at.column] === to,
    run: () => act((base, { column }, on) => alignedColumn(base, column, to, on), true),
  })
  const sort = (label: string, icon: TableIcon, order: Order): TableEntry => ({
    label,
    icon,
    disabled: model.rows.length < 2,
    run: () =>
      void pressLoaded(sorting).then(({ sortedColumn }) =>
        act((base, { column }, on) => sortedColumn(base, column, order, on)),
      ),
  })
  return [
    side('Align left', 'align-left', 'left'),
    side('Align centre', 'align-centre', 'center'),
    side('Align right', 'align-right', 'right'),
    null,
    sort('Sort ascending', 'sort-up', 'up'),
    sort('Sort descending', 'sort-down', 'down'),
  ]
}
const deleteRow = ({ act, at }: TableAsk): TableEntry => ({
  label: 'Delete row',
  icon: 'delete',
  danger: true,
  disabled: at.row < 0,
  run: () => act((base, { row }, on) => removedRow(base, row, on)),
})
const deleteColumn = ({ act, model }: TableAsk): TableEntry => ({
  label: 'Delete column',
  icon: 'delete',
  danger: true,
  disabled: model.header.length < 2,
  run: () => act((base, { column }, on) => removedColumn(base, column, on)),
})
export const rowEntries = (ask: TableAsk): TableEntry[] => [
  ...insertRows(ask),
  null,
  {
    label: 'Duplicate row',
    icon: 'duplicate',
    run: () =>
      ask.act((base, { row }) => ({
        next: duplicateRow(base, row),
        focus: { at: { row: row + 1, column: 0 }, offset: 0 },
      })),
  },
  {
    label: 'Clear row',
    icon: 'clear',
    run: () => ask.act((base, { row }) => cleared(base, rowRange(base, row)), true),
  },
  null,
  deleteRow(ask),
]
export const columnEntries = (ask: TableAsk): TableEntry[] => [
  ...insertColumns(ask),
  null,
  ...shaping(ask),
  null,
  {
    label: 'Duplicate column',
    icon: 'duplicate',
    run: () =>
      ask.act((base, { column }) => ({
        next: duplicateColumn(base, column),
        focus: { at: { row: -1, column: column + 1 }, offset: 0 },
      })),
  },
  {
    label: 'Clear column',
    icon: 'clear',
    run: () => ask.act((base, { column }) => cleared(base, columnRange(base, column)), true),
  },
  null,
  deleteColumn(ask),
]
export const cellEntries = (ask: TableAsk): TableEntry[] => [
  ...insertRows(ask),
  ...insertColumns(ask),
  null,
  ...shaping(ask),
  null,
  deleteRow(ask),
  deleteColumn(ask),
]
