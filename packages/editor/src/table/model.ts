import { keptWidths, WIDTHS_NOTE } from '@orden/markdown/comments'
import { leadOf } from '@orden/markdown/lead'
import { barsEscaped, cellBars, cellsOf } from '@orden/markdown/table-row'

export type Align = 'left' | 'center' | 'right' | null
export interface TableModel {
  header: string[]
  align: Align[]
  rows: string[][]
  names?: (string | null)[] | undefined
  pixels?: (number | null)[] | undefined
}
function widthsNote(model: TableModel): string {
  const { pixels } = model
  if (pixels?.length !== model.header.length || !pixels.some((one) => one !== null)) return ''
  return ` <!-- orden:widths ${pixels.map((one) => one ?? '-').join(',')} -->`
}
const ROW_NAME = /[ \t]\^([A-Za-z0-9-]+)[ \t]*$/
export function displayWidth(text: string): number {
  let width = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      (code >= 0x1f300 && code <= 0x1faff)
    width += wide ? 2 : 1
  }
  return width
}
function splitRow(line: string): string[] {
  const cells = cellsOf(line.trim().replace(/^\|/, '')).map((cell) => cell.trim())
  if (cells.length > 1 && !cells.at(-1)) cells.pop()
  return cells
}
function readAlign(cell: string): Align {
  const text = cell.trim()
  const left = text.startsWith(':')
  const right = text.endsWith(':')
  if (left && right) return 'center'
  if (left) return 'left'
  if (right) return 'right'
  return null
}
const isDelimiterRow = (line: string): boolean => /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(line)
export const tableLead = (source: string): string => source.slice(0, leadOf(source).indent)
export const unled = (source: string): string =>
  source
    .split('\n')
    .map((line) => line.slice(leadOf(line).indent))
    .join('\n')
export const led = (text: string, lead: string): string =>
  lead
    ? text
        .split('\n')
        .map((line) => lead + line)
        .join('\n')
    : text
export const parseLedTable = (source: string): TableModel | null => parseTable(unled(source))
export function parseTable(source: string): TableModel | null {
  const lines = source.split('\n').filter((line) => line.trim().length > 0)
  const [headerLine, delimiterLine, ...bodyLines] = lines
  if (headerLine === undefined || delimiterLine === undefined) return null
  if (!isDelimiterRow(delimiterLine)) return null
  const header = splitRow(headerLine)
  const align = splitRow(delimiterLine).map(readAlign)
  const named = bodyLines.map((line) => ROW_NAME.exec(line))
  const rows = bodyLines.map((line, at) => {
    const name = named[at]
    const cells = name ? line.slice(0, name.index) : line
    return splitRow(cells.replace(WIDTHS_NOTE, ''))
  })
  const names = named.map((name) => name?.[1] ?? null)
  const columns = rows.reduce((most, row) => Math.max(most, row.length), Math.max(header.length, align.length))
  const fit = (row: string[]) => Array.from({ length: columns }, (_, i) => row[i] ?? '')
  const pixels = keptWidths(bodyLines.join('\n'), columns)
  return {
    header: fit(header),
    align: Array.from({ length: columns }, (_, i) => align[i] ?? null),
    rows: rows.map(fit),
    ...(names.some(Boolean) ? { names } : {}),
    ...(pixels ? { pixels } : {}),
  }
}
const A_ROW = /^\s*\|.*[^\s|].*\|\s*$/
export const rowTyped = (text: string): TableModel | null => (A_ROW.test(text) ? parseTable(`${text}\n| - |`) : null)
interface CellSpan {
  from: number
  to: number
}
export function cellBounds(line: string): CellSpan[] {
  const words = leadOf(line).indent
  const lead = line.startsWith('|', words) ? words + 1 : words
  const bars = cellBars(line, lead)
  const cells = [...bars, line.length].map((to, at) => ({ from: at ? (bars[at - 1] ?? 0) + 1 : lead, to }))
  return bars.length && !line.slice((bars.at(-1) ?? 0) + 1).trim() ? cells.slice(0, -1) : cells
}
export function cellSpans(source: string): (CellSpan & { row: number; column: number; words: number })[] {
  let start = 0
  return source.split('\n').flatMap((line, at) => {
    const base = start
    start += line.length + 1
    if (at === 1) return []
    return cellBounds(line).map(({ from, to }, column) => {
      const lead = line.slice(from, to).search(/\S/)
      const words = from + (lead < 0 ? Math.min(1, to - from) : lead)
      return { row: at ? at - 2 : -1, column, from: base + from, to: base + to, words: base + words }
    })
  })
}
export function afterRow(model: TableModel, row: number): string {
  const name = model.names?.[row]
  return (row === 0 ? widthsNote(model) : '') + (name ? ` ^${name}` : '')
}
const MIN_CELL = 3
const WIDEST_PADDED = 40
export const paddedWidth = (text: string): number => Math.min(WIDEST_PADDED, displayWidth(text))
const padCell = (text: string, width: number): string => text + ' '.repeat(Math.max(0, width - displayWidth(text)))
function delimiterCell(align: Align, width: number): string {
  switch (align) {
    case 'left':
      return `:${'-'.repeat(Math.max(1, width - 1))}`
    case 'right':
      return `${'-'.repeat(Math.max(1, width - 1))}:`
    case 'center':
      return `:${'-'.repeat(Math.max(1, width - 2))}:`
    case null:
      return '-'.repeat(Math.max(MIN_CELL, width))
  }
}
export function columnWidth(model: TableModel, column: number): number {
  return model.rows.reduce(
    (most, row) => Math.max(most, paddedWidth(row[column] ?? '')),
    Math.max(MIN_CELL, paddedWidth(model.header[column] ?? '')),
  )
}
export function columnWidths(model: TableModel): number[] {
  const columns = Math.max(model.header.length, model.align.length)
  return Array.from({ length: columns }, (_, column) => columnWidth(model, column))
}
export function serializeRow(cells: readonly string[], widths: readonly number[]): string {
  return `| ${widths.map((width, i) => padCell(cells[i] ?? '', width)).join(' | ')} |`
}
export function serializeTable(model: TableModel, widths = columnWidths(model)): string {
  return [
    serializeRow(model.header, widths),
    `| ${widths.map((width, i) => delimiterCell(model.align[i] ?? null, width)).join(' | ')} |`,
    ...model.rows.map((cells, row) => serializeRow(cells, widths) + afterRow(model, row)),
  ].join('\n')
}
export const same = (one: readonly unknown[], other: readonly unknown[]): boolean =>
  one.length === other.length && one.every((value, at) => value === other[at])
export function sameModel(one: TableModel, other: TableModel): boolean {
  return (
    same(one.header, other.header) &&
    same(one.align, other.align) &&
    same(one.pixels ?? [], other.pixels ?? []) &&
    one.rows.length === other.rows.length &&
    one.rows.every((row, at) => same(row, other.rows[at] ?? []))
  )
}
export function insertColumn(model: TableModel, at: number): TableModel {
  return {
    header: withInserted(model.header, at, ''),
    align: withInserted(model.align, at, null),
    rows: model.rows.map((row) => withInserted(row, at, '')),
    names: model.names,
    pixels: model.pixels && withInserted(model.pixels, at, null),
  }
}
export function removeColumn(model: TableModel, at: number): TableModel {
  if (at < 0 || at >= model.header.length) return model
  if (model.header.length <= 1) return model
  return {
    header: withRemoved(model.header, at),
    align: withRemoved(model.align, at),
    rows: model.rows.map((row) => withRemoved(row, at)),
    names: model.names,
    pixels: model.pixels && withRemoved(model.pixels, at),
  }
}
export function insertRow(model: TableModel, at: number): TableModel {
  const blank = model.header.map(() => '')
  const names = model.names && withInserted(model.names, at, null)
  return { ...model, rows: withInserted(model.rows, at, blank), names }
}
export function duplicateRow(model: TableModel, at: number): TableModel {
  const copied = model.rows[at]
  if (!copied) return model
  const names = model.names && withInserted(model.names, at + 1, null)
  return { ...model, rows: withInserted(model.rows, at + 1, [...copied]), names }
}
export function duplicateColumn(model: TableModel, at: number): TableModel {
  if (at < 0 || at >= model.header.length) return model
  const twice = <T>(list: T[]): T[] => withInserted(list, at + 1, list[at] as T)
  return {
    header: twice(model.header),
    align: twice(model.align),
    rows: model.rows.map(twice),
    names: model.names,
    pixels: model.pixels && twice(model.pixels),
  }
}
export function removeRow(model: TableModel, at: number): TableModel {
  if (at < 0 || at >= model.rows.length) return model
  const names = model.names && withRemoved(model.names, at)
  return { ...model, rows: withRemoved(model.rows, at), names }
}
export function moveRow(model: TableModel, from: number, to: number): TableModel {
  if (from < 0 || from >= model.rows.length) return model
  if (to < 0 || to >= model.rows.length) return model
  const rows = [...model.rows]
  const [moved] = rows.splice(from, 1)
  if (moved === undefined) return model
  rows.splice(to, 0, moved)
  const names = model.names?.slice()
  const [name] = names?.splice(from, 1) ?? []
  names?.splice(to, 0, name ?? null)
  return { ...model, rows, names }
}
export function moveColumn(model: TableModel, from: number, to: number): TableModel {
  if (from < 0 || from >= model.header.length) return model
  if (to < 0 || to >= model.header.length) return model
  const swap = <T>(list: T[]) => {
    const next = [...list]
    const [moved] = next.splice(from, 1)
    if (moved === undefined) return list
    next.splice(to, 0, moved)
    return next
  }
  return {
    header: swap(model.header),
    align: swap(model.align),
    rows: model.rows.map(swap),
    names: model.names,
    pixels: model.pixels && swap(model.pixels),
  }
}
export type Order = 'up' | 'down'
export function setPixels(model: TableModel, column: number, width: number | null): TableModel {
  const pixels = model.header.map((_, at) => (at === column ? width : (model.pixels?.[at] ?? null)))
  return { ...model, pixels: pixels.some((one) => one !== null) ? pixels : undefined }
}
export function setAlign(model: TableModel, column: number, align: Align): TableModel {
  const next = [...model.align]
  next[column] = align
  return { ...model, align: next }
}
export function setCell(model: TableModel, row: number, column: number, value: string): TableModel {
  const clean = barsEscaped(value.replace(/[\r\n\t]+/g, ' '))
  if (row < 0) {
    const header = [...model.header]
    header[column] = clean
    return { ...model, header }
  }
  const rows = model.rows.map((existing, i) =>
    i === row ? existing.map((cell, j) => (j === column ? clean : cell)) : existing,
  )
  return { ...model, rows }
}
function withInserted<T>(list: T[], at: number, value: T): T[] {
  const next = [...list]
  next.splice(at, 0, value)
  return next
}
function withRemoved<T>(list: T[], at: number): T[] {
  const next = [...list]
  next.splice(at, 1)
  return next
}
