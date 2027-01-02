import { EditorSelection, type EditorState, type SelectionRange, type StateCommand } from '@codemirror/state'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import { expect, test } from 'vitest'
import { editorState, type StateOptions } from '../src/editor'
import { foldsIn } from '../src/shut'
import { parsed } from './parsed'
import { keptViews } from './views'

const open = keptViews()
function read(marked: string): { doc: string; ranges: SelectionRange[] } {
  const ranges: SelectionRange[] = []
  let doc = ''
  for (const piece of marked.split(/(‸|«[^»]*»)/u)) {
    const from = doc.length
    const picked = piece === '‸' || piece.startsWith('«')
    doc += picked ? piece.slice(1, -1) : piece
    if (picked) ranges.push(EditorSelection.range(from, doc.length))
  }
  return { doc, ranges }
}
export function noteState(marked: string, options: StateOptions = {}): EditorState {
  const { doc, ranges } = read(marked)
  const state = editorState({ ...options, doc })
  return parsed(ranges.length ? state.update({ selection: EditorSelection.create(ranges) }).state : state)
}
export function noteView(marked: string, options: StateOptions = {}): EditorView {
  const view = new EditorView({ state: noteState(marked, options), parent: document.body })
  open.push(view)
  return view
}
export type FoldLines = readonly [head: number, last: number]
export const foldLines = (state: EditorState): FoldLines[] =>
  foldsIn(state).map(({ from, to }) => [state.doc.lineAt(from).number, state.doc.lineAt(to).number])
export function shown({ doc, selection }: EditorState): string {
  let at = 0
  let out = ''
  for (const { from, to } of selection.ranges) {
    const words = doc.sliceString(from, to)
    out += doc.sliceString(at, from) + (from === to ? '‸' : `«${words}»`)
    at = to
  }
  return out + doc.sliceString(at)
}
export function after(marked: string, command: StateCommand, options: StateOptions = {}): string {
  let state = noteState(marked, options)
  command({ state, dispatch: (transaction) => (state = transaction.state) })
  return shown(state)
}
const SELECTION = /[‸«»]/gu
export function turns(command: StateCommand, rows: [marked: string, wanted: string][]) {
  test.each(rows)('%j becomes %j', (marked, wanted) => {
    const written = after(marked, command)
    expect(wanted.search(SELECTION) < 0 ? written.replace(SELECTION, '') : written).toBe(wanted)
  })
}
export function refuses(command: StateCommand, notes: string[]) {
  test.each(notes)('%j is left alone', (marked) => {
    let dispatched = false
    expect(command({ state: noteState(marked), dispatch: () => (dispatched = true) })).toBe(false)
    expect(dispatched).toBe(false)
  })
}
export function typed(view: EditorView, words: string) {
  view.dispatch(view.state.replaceSelection(words), { userEvent: 'input.type' })
  parsed(view.state)
}
export function press(view: EditorView, key: string, held: KeyboardEventInit = {}): boolean {
  return runScopeHandlers(
    view,
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...held }),
    'editor',
  )
}
