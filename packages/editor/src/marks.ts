import type { SyntaxNode } from '@lezer/common'
import { type ChangeSpec, EditorSelection, type EditorState, type StateCommand } from '@codemirror/state'
import { readHighlight } from '@orden/markdown/highlights'
import { RUN_MARKS, RUNS, type Span, treeTo } from './nodes'

function colourAfter(state: EditorState, mark: SyntaxNode): number {
  const highlight = mark.parent
  if (mark.name !== 'HighlightMark' || highlight?.name !== 'Highlight') return 0
  if (mark.from !== highlight.from) return 0
  return readHighlight(state.doc.sliceString(mark.to, highlight.to - mark.to + mark.from)).from
}
interface Run {
  open: Span
  close: Span
}
function codeRun(state: EditorState, code: SyntaxNode): Run {
  const said = state.doc.sliceString(code.from, code.to)
  const opening = /^`+ ?/u.exec(said)?.[0].length ?? 0
  const closing = / ?`+$/u.exec(said.slice(opening))?.[0].length ?? 0
  return {
    open: { from: code.from, to: code.from + opening },
    close: { from: code.to - closing, to: code.to },
  }
}
function runsOver(state: EditorState, from: number, to: number): Run[] {
  const runs: Run[] = []
  treeTo(state, to).iterate({
    from,
    to,
    enter: (node) => {
      if (node.to <= from || node.from >= to) return false
      if (node.name === 'InlineCode') {
        runs.push(codeRun(state, node.node))
        return false
      }
      const open = node.node.firstChild
      const close = node.node.lastChild
      if (RUNS.has(node.name) && open && close && open !== close && RUN_MARKS.has(open.name)) {
        runs.push({
          open: { from: open.from, to: open.to + colourAfter(state, open) },
          close: { from: close.from, to: close.to },
        })
      }
      return true
    },
  })
  return runs
}
function clearing(state: EditorState, from: number, to: number): ChangeSpec[] {
  const closings: ChangeSpec[] = []
  const openings: ChangeSpec[] = []
  const taken: ChangeSpec[] = []
  for (const { open, close } of runsOver(state, from, to)) {
    const before = open.to + state.sliceDoc(open.to, Math.max(open.to, from)).trimEnd().length
    const after = close.from - state.sliceDoc(Math.min(to, close.from), close.from).trimStart().length
    if (before > open.to) closings.unshift({ from: before, insert: state.sliceDoc(close.from, close.to) })
    else taken.push(open)
    if (after < close.from) openings.push({ from: after, insert: state.sliceDoc(open.from, open.to) })
    else taken.push(close)
  }
  return [...closings, ...taken, ...openings]
}
export const clearFormatting: StateCommand = ({ state, dispatch }) => {
  const update = state.changeByRange((range) => {
    if (range.empty) return { range }
    const changes = state.changes(clearing(state, range.from, range.to))
    return {
      changes,
      range: EditorSelection.range(changes.mapPos(range.from, 1), changes.mapPos(range.to, -1)),
    }
  })
  dispatch(state.update(update, { userEvent: 'input' }))
  return true
}
