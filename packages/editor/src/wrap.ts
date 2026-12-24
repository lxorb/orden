import { EditorSelection, type Extension, Prec, type SelectionRange } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { rangeWrittenAsIs } from './code'
import { inside, spansLines } from './commands'
import { marksAcross } from './line-door'
import type { WritingCommand } from './writing'

const MARKS = new Set(['`', '*', '_', '~', '='])
export const wrapIn =
  (typed: string): WritingCommand =>
  (view) => {
    const { state } = view
    if (!MARKS.has(typed) || state.readOnly) return false
    if (state.selection.ranges.some((range) => range.empty)) return false
    const ticked = (range: SelectionRange) =>
      typed === '`' &&
      !spansLines(state, range) &&
      state.sliceDoc(range.from - 1, range.to + 1) === `\`${state.sliceDoc(range.from, range.to)}\``
    if (state.selection.ranges.some((range) => !ticked(range) && rangeWrittenAsIs(state, range))) return false
    if (state.selection.ranges.some((range) => spansLines(state, range))) return marksAcross(typed, true)(view)
    const change = state.changeByRange((range) => {
      const { from, to } = inside(state, range.from, range.to)
      const forward = range.head >= range.anchor
      return {
        changes: [
          { from, insert: typed },
          { from: to, insert: typed },
        ],
        range: forward ? EditorSelection.range(from + 1, to + 1) : EditorSelection.range(to + 1, from + 1),
      }
    })
    view.dispatch(state.update(change, { scrollIntoView: true, userEvent: 'input.type' }))
    return true
  }
export const wrapSelection = (): Extension =>
  Prec.high(
    EditorView.inputHandler.of((view, from, to, typed) => {
      const { main } = view.state.selection
      return !view.compositionStarted && from === main.from && to === main.to && wrapIn(typed)(view)
    }),
  )
