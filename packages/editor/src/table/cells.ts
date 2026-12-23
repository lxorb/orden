import type { EditorView } from '@codemirror/view'
import { headingWords } from '@orden/markdown/escapes'
import { element } from '../element'
import { selectionIn } from './caret'
import type { TableModel } from './model'
import type { CellAddress, Side } from './navigation'

export function posOnRow(view: EditorView, line: { from: number; to: number }, side: Side, x: number) {
  const anchor = side === 'above' ? view.coordsAtPos(line.to, -1) : view.coordsAtPos(line.from, 1)
  if (!anchor) return side === 'above' ? line.to : line.from
  const pos = view.posAtCoords({ x, y: (anchor.top + anchor.bottom) / 2 })
  return pos === null ? line.from : Math.max(line.from, Math.min(line.to, pos))
}
export function collapsedAt(cell: HTMLElement, offset: number): boolean {
  const selection = selectionIn(cell)
  return selection !== null && selection.from === offset && selection.to === offset
}
export const attached = (node: Node): boolean => node.isConnected
export const sameCell = (a: CellAddress, b: CellAddress | undefined): boolean =>
  a.row === b?.row && a.column === b.column
export const PASTE_TEXT = 'orden:paste-text'
export const WINDOWED = 150
export const AROUND = 40
export const GUESSED_ROW = 32
export function drawStill(wrap: HTMLElement, model: TableModel) {
  const cell = (tag: 'th' | 'td', text: string, row: number, column: number) => {
    const attributes = { 'data-row': row, 'data-column': column, 'data-source': text }
    const one = element(tag, '', attributes, headingWords(text))
    const align = model.align[column]
    if (align) one.style.textAlign = align
    return one
  }
  const heads = model.header.map((text, column) => {
    const th = cell('th', text, -1, column)
    const width = model.pixels?.[column]
    if (width != null) th.style.width = `${width}px`
    return th
  })
  const rows = model.rows.length
  const drawn = rows > WINDOWED ? 2 * AROUND : rows
  const body = model.rows
    .slice(0, drawn)
    .map((cells, row) =>
      element('tr', '', { 'data-row': row }, ...cells.map((text, column) => cell('td', text, row, column))),
    )
  if (drawn < rows) body.push(gapRow(model.header.length, (rows - drawn) * GUESSED_ROW))
  const head = element('thead', '', {}, element('tr', '', {}, ...heads))
  const table = element('table', 'orden-table', {}, head, element('tbody', '', {}, ...body))
  wrap.replaceChildren(element('div', 'orden-table-scroll', {}, table))
}
export function gapRow(columns: number, height: number): HTMLTableRowElement {
  const td = element('td', '', { colspan: Math.max(1, columns) })
  td.style.height = `${height}px`
  return element('tr', 'orden-table-gap', { 'aria-hidden': 'true' }, td)
}
