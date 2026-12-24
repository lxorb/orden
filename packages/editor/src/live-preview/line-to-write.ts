import { EditorSelection } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { loneCaret } from '../nodes'
import { TableWidget } from '../table/widget'
import { blockDecorations } from './blocks'

function makeLine(view: EditorView) {
  const { state } = view
  const head = loneCaret(state)?.head
  if (head === undefined || state.readOnly || view.compositionStarted) return
  const drawn = state.field(blockDecorations).decorations.iter(head)
  for (; drawn.value && drawn.from <= head; drawn.next()) {
    const { block, widget } = drawn.value.spec as { block?: boolean; widget?: unknown }
    if (!block || drawn.from === drawn.to) continue
    const above = drawn.from === head
    const insert = !above && widget instanceof TableWidget ? '\n\n' : '\n'
    view.dispatch({
      changes: { from: head, insert },
      selection: EditorSelection.cursor(above ? head : head + insert.length),
      userEvent: 'input.type',
    })
    return
  }
}
const INPUT_METHOD = 229
export const lineToWrite = EditorView.domEventObservers({
  keydown: (event, view) => {
    if (event.keyCode === INPUT_METHOD) makeLine(view)
  },
  keypress: (event, view) => {
    if (event.key !== 'Enter' && !event.ctrlKey && !event.metaKey) makeLine(view)
  },
  paste: (_event, view) => makeLine(view),
})
