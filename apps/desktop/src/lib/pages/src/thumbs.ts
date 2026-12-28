import type { InkStroke, PageNode } from '@orden/markdown/canvas'
import { overlaps, strokeBox } from '../../plane/src/api'
import { sharpness } from '../../pdf/src/api'

interface Sheet {
  width: number
  height: number
}
interface Shelves {
  columns: number
  cell: number
  heightOf: (shelf: number) => number
}
interface Shelf {
  least: number
  gap: number
  edge: number
}
export function shelvesOf(sheets: readonly Sheet[], wide: number, shelf: Shelf): Shelves {
  const { least, gap, edge } = shelf
  const columns = Math.max(1, Math.floor((wide + gap) / (least + gap)))
  const cell = Math.max(0, (wide - gap * (columns - 1)) / columns)
  const inner = Math.max(0, cell - 2 * edge)
  const taller = (most: number, { width, height }: Sheet) => Math.max(most, width > 0 ? height / width : 1)
  const heightOf = (at: number) =>
    inner * sheets.slice(at * columns, (at + 1) * columns).reduce(taller, 0) + 2 * edge + gap
  return { columns, cell, heightOf }
}
interface ThumbSize {
  scale: number
  tall: number
  ratio: number
  width: number
  height: number
}
export function thumbSize(sheet: Sheet, wide: number, wanted: number): ThumbSize {
  const scale = sheet.width > 0 ? wide / sheet.width : 1
  const tall = sheet.height * scale
  const ratio = sharpness(wide, tall, wanted)
  return {
    scale,
    tall,
    ratio,
    width: Math.max(1, Math.round(wide * ratio)),
    height: Math.max(1, Math.round(tall * ratio)),
  }
}
export interface SheetDrawn {
  ink: readonly InkStroke[]
  from: readonly unknown[]
}
export const strokesOn = (page: PageNode, all: readonly InkStroke[]): InkStroke[] =>
  all.filter((stroke) => overlaps(strokeBox(stroke), page))
export function sheetDrawn(page: PageNode, all: readonly InkStroke[], ...look: readonly unknown[]): SheetDrawn {
  const ink = strokesOn(page, all)
  return { ink, from: [page.x, page.y, page.width, page.height, page.file, page.page, ...look, ...ink] }
}
export const sameSheet = (one: SheetDrawn, other: SheetDrawn): boolean =>
  one.from.length === other.from.length && one.from.every((part, at) => part === other.from[at])
