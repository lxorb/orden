import { syntaxTree } from '@codemirror/language'
import type { StateEffect } from '@codemirror/state'
import { type BlockInfo, BlockType, EditorView } from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { frontMatterBlock } from '@orden/markdown/front-matter'

export function topLine(view: EditorView): number {
  const top = view.scrollDOM.getBoundingClientRect().top - view.documentTop
  return view.lineBlockAtHeight(Math.max(0, top)).from
}
export const caretLine = (view: EditorView): number => view.state.doc.lineAt(view.state.selection.main.head).number - 1
export const placeAt = (pos: number): StateEffect<unknown> | null =>
  pos > 0 ? EditorView.scrollIntoView(pos, { y: 'start' }) : null
export function showLine(view: EditorView, pos: number) {
  const place = placeAt(view.state.doc.lineAt(Math.min(Math.max(0, pos), view.state.doc.length)).from)
  if (place) view.dispatch({ effects: place })
  else view.scrollDOM.scrollTop = 0
}
export interface Spot {
  readonly line: number
  readonly lift: number
}
export const TOP: Spot = { line: -1, lift: -Infinity }
export function textBlockAt(view: EditorView, pos: number): BlockInfo {
  const whole = view.lineBlockAt(pos)
  const parts = typeof whole.type === 'number' ? [whole] : whole.type
  const beside = ({ type }: BlockInfo) => type === BlockType.WidgetBefore || type === BlockType.WidgetAfter
  return parts.find((one) => !beside(one) && one.from <= pos && pos <= one.to) ?? whole
}
function blockStart(view: EditorView, pos: number): number {
  const doc = view.state.doc
  let line = doc.lineAt(pos)
  while (!line.text.trim() && line.number < doc.lines) line = doc.line(line.number + 1)
  let node: SyntaxNode = syntaxTree(view.state).resolveInner(line.from, 1)
  while (node.parent?.parent) node = node.parent
  return node.parent ? Math.min(node.from, line.from) : line.from
}
export function spotOf(view: EditorView): Spot {
  const scroller = view.scrollDOM
  if (scroller.scrollTop <= 0) return TOP
  const edge = scroller.getBoundingClientRect().top
  const head = view.dom.querySelector('.orden-note-head')?.getBoundingClientRect()
  if (head && head.bottom > edge) return { line: -1, lift: edge - head.top }
  const height = edge - view.documentTop
  const whole = view.lineBlockAtHeight(height)
  const parts = typeof whole.type === 'number' ? [whole] : whole.type
  const part = parts.find((one) => one.top <= height && height < one.bottom) ?? whole
  const matter = frontMatterBlock(view.state.doc.toString())
  const at = matter && part.from < matter.to ? Math.min(matter.to, view.state.doc.length) : part.from
  const from = blockStart(view, at)
  return { line: view.state.doc.lineAt(from).number - 1, lift: height - textBlockAt(view, from).top }
}
function spotTop(view: EditorView, spot: Spot): number {
  const scroller = view.scrollDOM
  const edge = scroller.getBoundingClientRect().top
  if (spot.line < 0) {
    const head = view.dom.querySelector('.orden-note-head')?.getBoundingClientRect()
    return head ? scroller.scrollTop + head.top - edge + spot.lift : 0
  }
  const doc = view.state.doc
  const pos = doc.line(Math.min(spot.line + 1, doc.lines)).from
  return scroller.scrollTop + textBlockAt(view, pos).top + view.documentTop - edge + spot.lift
}
export function toSpot(view: EditorView, spot: Spot): void {
  placeSpot(view, spot, 4)
  if (view.dom.isConnected) view.coordsAtPos(view.viewport.from)
}
function placeSpot(view: EditorView, spot: Spot, tries: number): void {
  view.requestMeasure({
    read: () => Math.max(0, spotTop(view, spot)),
    write: (top) => {
      if (Math.abs(view.scrollDOM.scrollTop - top) <= 0.5) return
      view.scrollDOM.scrollTop = top
      if (tries > 1) placeSpot(view, spot, tries - 1)
    },
  })
}
