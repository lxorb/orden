import {
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type Extension,
  type SelectionRange,
  Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import type { Command, EditorView } from '@codemirror/view'
import { cellBars } from '@orden/markdown/table-row'
import { type DocView, documentOf } from './shared'
import { type BindingSpec, boundKeymap } from './shortcuts'
import { cellBounds } from './table/model'
import { caretInCell, cellPlace } from './table/widget'

export type Landing = (make: (state: EditorState) => TransactionSpec | null) => void
export type WritingCommand = (target: DocView) => boolean

const at = (state: EditorState, selection: EditorSelection): EditorState =>
  state.update({ selection, filter: false }).state
const only = (range: SelectionRange) => EditorSelection.create([range])
function cellOn(state: EditorState, head: number): { from: number; to: number } | null {
  const line = state.doc.lineAt(head)
  const cell = cellBounds(line.text).find((one) => line.from + one.to >= head)
  return cell ? { from: line.from + cell.from, to: line.from + cell.to } : null
}
export function insideCell(state: EditorState, spec: TransactionSpec): Transaction | null {
  const line = state.doc.lineAt(state.selection.main.head)
  const cell = cellOn(state, state.selection.main.head)
  if (!cell) return null
  const made = state.update(spec, { filter: false })
  const { main } = made.newSelection
  const inside = (from: number, to: number) => from >= cell.from && to <= cell.to
  const moves = made.changes.empty && !main.eq(state.selection.main) && inside(main.from, main.to)
  const written: ('inside' | 'beside')[] = []
  made.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    const startsLine = from === line.to && inserted.lines > 1 && !inserted.line(1).length
    if (inside(from, to)) written.push('inside')
    else if (from <= line.to && to >= line.from && !startsLine) written.push('beside')
  })
  if (written.includes('beside') || !(moves || written.includes('inside'))) return null
  const start = made.changes.mapPos(cell.from, -1)
  const text = made.newDoc.sliceString(start, made.changes.mapPos(cell.to, 1))
  const changes: ChangeSpec[] = [
    ...cellBars(text).map((bar) => ({ from: start + bar, insert: '\\' })),
    ...[...text.matchAll(/\n/g)].map(({ index }) => ({ from: start + index, to: start + index + 1, insert: ' ' })),
  ]
  return changes.length ? state.update(spec, { changes, sequential: true, filter: false }) : made
}
function onNewLine(state: EditorState, make: (state: EditorState) => TransactionSpec | null): Transaction {
  const { doc } = state
  const barred = (number: number) => cellBars(doc.line(number).text).length > 0
  let { number } = doc.lineAt(state.selection.main.head)
  while (number < doc.lines && barred(number) && barred(number + 1)) number++
  const { to } = doc.line(number)
  const opened = state.update({ changes: { from: to, insert: '\n\n' }, selection: { anchor: to + 2 }, filter: false })
  const { changes = [], ...spec } = make(opened.state) ?? {}
  return state.update({
    ...spec,
    changes: opened.changes.compose(opened.state.changes(changes)),
    filter: false,
  })
}
export function later(view: DocView, over?: SelectionRange, focuses = false): Landing {
  const cell = over ? null : cellPlace(view)
  const asked = view.state
  const note = documentOf(view)
  const end = cell && cellOn(asked, cell.head)?.to
  const bar = end && end < asked.doc.length ? [EditorSelection.range(end, end + 1)] : []
  const aimed = over ?? cell
  const from = aimed ? EditorSelection.create([aimed, ...bar]) : asked.selection
  const place = note?.hold(from)
  let landed = false
  const write: Landing = (make) => {
    const held = place ? place.at : view.state.doc.eq(asked.doc) ? from : view.state.selection
    const shown = !note || documentOf(view) === note
    const whole = { from: 0, to: asked.doc.length }
    const now = shown ? view.state : asked.update({ changes: { ...whole, insert: note.text }, filter: false }).state
    const state = at(now, cell ? only(held.main) : held)
    const spec = make(state)
    if (!spec) return
    if (state.readOnly) throw new TypeError('The note is read only.')
    landed = true
    if (!cell && !over && shown && held.eq(now.selection)) {
      view.dispatch(spec)
      if (focuses) (view as EditorView).focus()
      return
    }
    const gone = held.ranges.length < from.ranges.length
    const made = cell
      ? ((gone ? null : insideCell(state, spec)) ?? onNewLine(state, make))
      : state.update(spec, { filter: false })
    const caret = cell && shown ? cellPlace(view, false) : null
    const next = caret?.eq(held.main) ? made.newSelection.main : caret?.map(made.changes, 1)
    const userEvent = made.annotation(Transaction.userEvent)
    if (note && !made.changes.empty) note.local(made.changes, made.newSelection, null, userEvent, state.selection)
    else if (!note) view.dispatch({ changes: made.changes, ...(userEvent ? { userEvent } : {}) })
    if (!shown) note.moved({ head: made.newSelection.main.head, focused: false, typed: true })
    if (next) caretInCell(view as EditorView, next, focuses)
  }
  return (make) => {
    if (landed) throw new Error('A place is written in once.')
    if (note && place) note.land(place, () => write(make))
    else write(make)
  }
}
export function aimAt(view: EditorView, { clientX: x, clientY: y }: MouseEvent) {
  view.dispatch({ selection: { anchor: view.posAtCoords({ x, y }, false) } })
  view.focus()
}
function focusHere(view: EditorView) {
  const cell = cellPlace(view)
  if (cell) caretInCell(view, cell, true)
  else view.focus()
}
export function asks(state: EditorState, command: WritingCommand): { ran: boolean; spec: TransactionSpec | null } {
  const specs: TransactionSpec[] = []
  const ran = command({ state, dispatch: (spec) => void specs.push(spec) })
  return { ran, spec: specs[0] ?? null }
}
export function takesHere(view: EditorView, command: WritingCommand): boolean {
  if (view.state.readOnly) return false
  const cell = cellPlace(view, false)
  if (!cell) return true
  const state = at(view.state, only(cell))
  const { ran, spec } = asks(state, command)
  return spec ? insideCell(state, spec) !== null : ran
}
export function wordsChosen(view: EditorView): boolean {
  const cell = cellPlace(view, false)
  return cell ? !cell.empty : view.state.selection.ranges.some((range) => !range.empty)
}
const forCell = (spec: BindingSpec): BindingSpec[] => {
  const cell: Command | undefined =
    spec.on === 'text' || spec.on === 'selection'
      ? (view) => takesHere(view, spec.run) && (runHere(view, spec.run), true)
      : spec.cell
  return cell ? [{ ...spec, on: 'writable', run: cell, scope: 'cell', preventDefault: false }] : []
}
export const cellKeymap = (specs: BindingSpec[]): Extension => boundKeymap(specs.flatMap(forCell))
export function runHere(view: EditorView, command: WritingCommand) {
  if (!cellPlace(view)) {
    command(view)
    view.focus()
  } else if (takesHere(view, command)) later(view, undefined, true)((state) => asks(state, command).spec)
  else focusHere(view)
}
export const inCell = (view: EditorView): boolean => cellPlace(view, false) !== null
export function canRun(view: EditorView, spec: BindingSpec): boolean {
  if (spec.on === 'text') return takesHere(view, spec.run)
  if (spec.on === 'block') return !view.state.readOnly && !inCell(view)
  return spec.on !== 'writable' || !view.state.readOnly
}
export function runSpec(view: EditorView, spec: BindingSpec) {
  if (spec.on === 'text' || spec.on === 'selection') runHere(view, spec.run)
  else {
    spec.run(view)
    if (!spec.asks) focusHere(view)
  }
}
