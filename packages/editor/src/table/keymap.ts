import type { SelectionRange, Transaction } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import type { Command, EditorView } from '@codemirror/view'
import { insertTable } from '../commands'
import { loneCaret } from '../nodes'
import { besides, type BindingSpec } from '../shortcuts'
import { stillOn } from '../shared'
import { rowTyped, serializeTable } from './model'
import { lineBeside, renderedTables, type Side, tableAt, tableCrossed, tableWrite } from './navigation'
import type { Landing } from './view'
import { cellPlace, tableViewAt, withTableView } from './widget'

function walkInto(
  side: Side,
  move: (view: EditorView, range: SelectionRange) => SelectionRange,
  where: (view: EditorView) => Landing,
): Command {
  return (view) => {
    const caret = loneCaret(view.state)
    const span = caret && tableCrossed(view.state, caret.head, move(view, caret).head)
    return span ? (tableViewAt(view, span.from)?.enter(side, where(view)) ?? false) : false
  }
}
function reachUp(view: EditorView): boolean {
  const { state } = view
  const { doc } = state
  const caret = loneCaret(state)
  if (!caret) return false
  const line = doc.lineAt(caret.head)
  if (!line.text.trim() || caret.head !== line.from || line.number < 2) return false
  if (syntaxTree(state).resolveInner(line.from, 1).name !== 'Paragraph') return false
  const blank = doc.line(line.number - 1)
  if (blank.text.trim()) return false
  const span = renderedTables(state).find((one) => one.to === blank.from - 1)
  return span ? (tableViewAt(view, span.from)?.enter('below', 'end') ?? false) : false
}
function caretX(view: EditorView): Landing {
  const { head, goalColumn } = view.state.selection.main
  if (goalColumn !== undefined) return { x: view.contentDOM.getBoundingClientRect().left + goalColumn }
  const coords = view.coordsAtPos(head)
  return coords ? { x: coords.left } : 'start'
}
const down = (view: EditorView, range: SelectionRange) => view.moveVertically(range, true)
const up = (view: EditorView, range: SelectionRange) => view.moveVertically(range, false)
const forward = (view: EditorView, range: SelectionRange) => view.moveByChar(range, true)
const backward = (view: EditorView, range: SelectionRange) => view.moveByChar(range, false)
const ahead = walkInto('above', forward, () => 'start')
const behind = walkInto('below', backward, () => 'end')
function editAt(view: EditorView, made: Transaction, from: number, row: number) {
  const span = tableAt(made.state, from)
  if (!span) {
    view.dispatch(made)
    return
  }
  const line = lineBeside(made.state, span, 'below')
  view.dispatch(made, { changes: line.changes, selection: { anchor: line.from }, sequential: true, filter: false })
  const still = stillOn(view)
  withTableView(() => {
    if (still()) tableViewAt(view, span.from)?.focusCell({ row, column: 0 }, 'all')
  })
}
const newTable = insertTable(2, 3, false)
export const insertTableToEdit: Command = (view) =>
  !cellPlace(view) &&
  newTable({ state: view.state, dispatch: (made) => editAt(view, made, made.newSelection.main.head, -1) })
const beginTable: Command = (view) => {
  const { state } = view
  const caret = loneCaret(state)
  if (state.readOnly || !caret) return false
  const line = state.doc.lineAt(caret.head)
  const model = rowTyped(line.text)
  if (caret.head !== line.to || !model) return false
  const node = syntaxTree(state).resolveInner(line.from, 1)
  if (node.name !== 'Paragraph' || node.from !== line.from || node.to !== line.to) return false
  const written = serializeTable({ ...model, rows: [model.header.map(() => '')] })
  const under = line.number < state.doc.lines && state.doc.line(line.number + 1).text.trim() ? '\n' : ''
  const made = state.update({
    changes: { from: line.from, to: line.to, insert: written + under },
    selection: { anchor: line.from + written.length },
    userEvent: 'input',
    annotations: tableWrite.of(true),
  })
  editAt(view, made, line.from + 1, 0)
  return true
}
export const tableBindings: BindingSpec[] = [
  besides('table.begin', 'Turn a typed row into a table', 'Enter', beginTable),
  besides('table.below', 'Into the table below', 'ArrowDown', walkInto('above', down, caretX)),
  besides('table.above', 'Into the table above', 'ArrowUp', walkInto('below', up, caretX)),
  besides('table.ahead', 'Forward into the table', 'ArrowRight', ahead),
  besides('table.behind', 'Back into the table', 'ArrowLeft', behind),
  besides('table.delete', 'Forward into the table instead of deleting', 'Delete', ahead),
  besides(
    'table.backspace',
    'Back into the table instead of deleting',
    'Backspace',
    (view) => behind(view) || reachUp(view),
  ),
]
