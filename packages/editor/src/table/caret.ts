import { type EditorView, ViewPlugin } from '@codemirror/view'
import type { Side } from './navigation'

export function selectionIn(element: HTMLElement): { from: number; to: number } | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) return null
  return {
    from: offsetOf(element, range.startContainer, range.startOffset),
    to: offsetOf(element, range.endContainer, range.endOffset),
  }
}
export function focusOffset(element: HTMLElement): number | null {
  const selection = window.getSelection()
  const node = selection?.focusNode
  if (!selection || !node || !element.contains(node)) return null
  return offsetOf(element, node, selection.focusOffset)
}
export const caretOffset = (element: HTMLElement): number => selectionIn(element)?.to ?? 0
export function offsetOf(element: HTMLElement, node: Node, offset: number): number {
  const measured = document.createRange()
  measured.selectNodeContents(element)
  measured.setEnd(node, offset)
  return measured.toString().length
}
export function rangeIn(element: HTMLElement, from: number, to: number): Range {
  const range = document.createRange()
  range.setStart(...pointAt(element, from))
  range.setEnd(...pointAt(element, to))
  return range
}
export const selectIn = (element: HTMLElement, from: number, to = from) => apply(rangeIn(element, from, to))
export const fieldCarets = ViewPlugin.define(({ dom, contentDOM }) => {
  let left: (() => void) | null = null
  const blur = ({ target }: Event) => {
    left = null
    if (!(target instanceof HTMLElement) || target === contentDOM) return
    const stood = selectionIn(target)
    if (stood) left = () => document.activeElement === target && selectIn(target, stood.from, stood.to)
  }
  const home = () => left?.()
  dom.addEventListener('blur', blur, true)
  dom.addEventListener('orden-keyboard-home', home, true)
  return {
    destroy() {
      dom.removeEventListener('blur', blur, true)
      dom.removeEventListener('orden-keyboard-home', home, true)
    },
  }
})
interface CaretFromPoint {
  caretRangeFromPoint?: (x: number, y: number) => Range | null
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
}
function pointUnder(element: HTMLElement, x: number, y: number): [Node, number] | null {
  const finder: CaretFromPoint = document
  const range = finder.caretRangeFromPoint?.(x, y)
  const position = range ? null : finder.caretPositionFromPoint?.(x, y)
  const node = range?.startContainer ?? position?.offsetNode
  return node && element.contains(node) ? [node, range?.startOffset ?? position?.offset ?? 0] : null
}
export function offsetAtPoint(element: HTMLElement, x: number, y: number): number | null {
  const point = pointUnder(element, x, y)
  return point && offsetOf(element, ...point)
}
export function selectAtPoint(element: HTMLElement, x: number, y: number) {
  const point = pointUnder(element, x, y)
  selectIn(element, point ? offsetOf(element, ...point) : offsetBeside(element, x, y))
}
function offsetBeside(element: HTMLElement, x: number, y: number): number {
  let nearest = { offset: 0, away: Infinity }
  for (let offset = 0; offset <= element.textContent.length; offset++) {
    const { left, top, bottom } = rangeIn(element, offset, offset).getBoundingClientRect()
    const away = Math.abs(left - x) + (y < top || y > bottom ? window.innerWidth : 0)
    if (away < nearest.away) nearest = { offset, away }
  }
  return nearest.offset
}
export function caretRect(): DOMRect | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  const rect = range.getClientRects()[0] ?? range.getBoundingClientRect()
  return rect.height > 0 ? rect : null
}
export function textRows(element: HTMLElement): DOMRect[] {
  const range = document.createRange()
  range.selectNodeContents(element)
  return Array.from(range.getClientRects()).filter((rect) => rect.height > 0)
}
export function caretAtEdge(element: HTMLElement, edge: 'top' | 'bottom'): boolean {
  const rows = textRows(element)
  const caret = caretRect()
  if (rows.length < 2 || !caret) return true
  const y = (caret.top + caret.bottom) / 2
  const row = edge === 'top' ? rows[0] : rows.at(-1)
  if (!row) return true
  return y >= row.top - 1 && y <= row.bottom + 1
}
function pointAt(element: HTMLElement, offset: number): [Node, number] {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  let remaining = offset
  let last: Text | null = null
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (remaining <= node.length) return [node, remaining]
    remaining -= node.length
    last = node
  }
  return last ? [last, last.length] : [element, 0]
}
function apply(range: Range) {
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}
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
