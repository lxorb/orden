import { barsEscaped } from '@orden/markdown/table-row'
import { type Align, cellBounds, same, type TableModel } from './model'
import type { Span } from '../nodes'

export function cellSpans(source: string): (Span & { row: number; column: number; words: number })[] {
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
