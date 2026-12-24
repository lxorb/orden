import { EditorSelection, type SelectionRange } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { imeTook } from '../ime'
import { loneCaret } from '../nodes'
import { TableWidget } from '../table/widget'
import { blockDecorations } from './blocks'

function makeLine(view: EditorView, at: SelectionRange | null) {
  const { state } = view
  if (!at || state.readOnly || view.compositionStarted) return
  state.field(blockDecorations).decorations.between(at.from, at.from, (from, to, { spec }) => {
    const { block, widget } = spec as { block?: boolean; widget?: unknown }
    if (!block || from === to) return undefined
    const above = from === at.from
    const insert = !above && widget instanceof TableWidget ? '\n\n' : '\n'
    const by = insert.length
    view.dispatch({
      changes: { from: at.from, insert },
      selection: EditorSelection.range(above ? at.from : at.from + by, at.empty && above ? at.to : at.to + by),
      userEvent: 'input.type',
    })
    return false
  })
}
function writeAt(view: EditorView, at: SelectionRange | null) {
  const pressed = document.getSelection()?.focusNode
  const block = pressed instanceof Element ? pressed : pressed?.parentElement
  if (view.hasFocus && block?.closest('[contenteditable="false"]')) view.dispatch({})
  makeLine(view, at)
}
export const lineToWrite = EditorView.domEventObservers({
  keydown(event, view) {
    const { ranges, main } = view.state.selection
    if (imeTook(event)) writeAt(view, ranges.length === 1 ? main : null)
  },
  keypress(event, view) {
    if (event.key !== 'Enter' && !event.ctrlKey && !event.metaKey) writeAt(view, loneCaret(view.state))
  },
  paste(_event, view) {
    writeAt(view, loneCaret(view.state))
  },
})
