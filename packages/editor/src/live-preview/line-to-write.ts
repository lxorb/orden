import { EditorSelection } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { imeTook } from '../ime'
import { loneCaret } from '../nodes'
import { TableWidget } from '../table/widget'
import { blockDecorations } from './blocks'

function makeLine(view: EditorView) {
  const { state } = view
  const head = loneCaret(state)?.head
  if (head === undefined || state.readOnly || view.compositionStarted) return
  state.field(blockDecorations).decorations.between(head, head, (from, to, { spec }) => {
    const { block, widget } = spec as { block?: boolean; widget?: unknown }
    if (!block || from === to) return undefined
    const above = from === head
    const insert = !above && widget instanceof TableWidget ? '\n\n' : '\n'
    view.dispatch({
      changes: { from: head, insert },
      selection: EditorSelection.cursor(above ? head : head + insert.length),
      userEvent: 'input.type',
    })
    return false
  })
}
function writeAtTheCaret(view: EditorView) {
  const pressed = document.getSelection()?.focusNode
  const block = pressed instanceof Element ? pressed : pressed?.parentElement
  if (view.hasFocus && block?.closest('[contenteditable="false"]')) view.dispatch({})
  makeLine(view)
}
export const lineToWrite = EditorView.domEventObservers({
  keydown(event, view) {
    if (imeTook(event)) writeAtTheCaret(view)
  },
  keypress(event, view) {
    if (event.key !== 'Enter' && !event.ctrlKey && !event.metaKey) writeAtTheCaret(view)
  },
  paste(_event, view) {
    writeAtTheCaret(view)
  },
})
