// @vitest-environment jsdom
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import '@orden/markdown/eager'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { press } from '../test/notes'
import { noRects } from '../test/views'
import { askAiFence, aiFenceAt, setAiRunner } from './ai/run'
import { deleteBlocks, turnBlocksInto } from './block/commands'
import { insertChart, insertPageBreak } from './commands'
import { copyMarkdown } from './copy'
import { createEditor } from './editor'
import { ordenBindings, standardBindings } from './keymap'
import { loadLineCommands } from './line-door'
import { pastePlain } from './paste'
import { placed } from './paste-place'
import { redoEdit, SharedDoc, undoEdit } from './shared'

type Step = (view: EditorView) => unknown
const head = (view: EditorView) => view.state.selection.main.head
const typed =
  (letter: string): Step =>
  (view) =>
    view.dispatch({ ...view.state.replaceSelection(letter), userEvent: 'input.type' })
const pressed =
  (key: string, keyCode: number): Step =>
  (view) =>
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }))
const COMMANDS: [string, Step][] = [
  ...[...ordenBindings, ...standardBindings]
    .filter(({ run }) => ![undoEdit, redoEdit, copyMarkdown, pastePlain].includes(run))
    .map(({ id, run }): [string, Step] => [id, run]),
  ['the block menu, Delete', (view) => deleteBlocks(view, head(view))],
  ['the block menu, Turn into a quote', (view) => turnBlocksInto(view, head(view), 'quote')],
  ['Enter', pressed('Enter', 13)],
  ['a chart', insertChart],
  ['a page break', insertPageBreak],
  ['a paste', (view) => view.dispatch(placed(view.state, 'pasted'))],
  ['a drop', (view) => view.dispatch({ changes: { from: head(view), insert: 'dropped' }, userEvent: 'input.drop' })],
  ['a change that does not say what it is', (view) => view.dispatch({ changes: { from: head(view), insert: 'new' } })],
]
const NOTES = ['one\n\ntwo\n\nthree', 'one\n\ntwo', '# one\n\n- one\n    - two\n    - three', '> one\n> two\n> three']
const FROM_THE_ROOM = 'room\n\n'
const NOTE_KINDS = {
  'a note without a document behind it': () => ({}),
  'a note': (doc: string) => ({ shared: new SharedDoc(doc) }),
  'a note written in a room': (doc: string) => {
    const shared = new SharedDoc(doc)
    return { shared, arrive: () => shared.arrived([{ from: 0, to: 0, insert: FROM_THE_ROOM }]) }
  },
}

let view: EditorView | null = null
beforeAll(async () => {
  noRects()
  await loadLineCommands()
})
beforeEach(() => void vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000))
afterEach(() => {
  view?.destroy()
  view = null
  vi.restoreAllMocks()
})
function stepsOf(kind: keyof typeof NOTE_KINDS, doc: string, steps: readonly Step[]) {
  const made: { shared?: SharedDoc; arrive?: () => void } = NOTE_KINDS[kind](doc)
  const opened = createEditor({ parent: document.body, doc, ...(made.shared ? { shared: made.shared } : {}) })
  view = opened
  const at = doc.indexOf('two') + 3
  opened.dispatch({ selection: EditorSelection.cursor(at), userEvent: 'select' })
  ensureSyntaxTree(opened.state, doc.length, 10_000)
  const text = () => opened.state.doc.toString().replaceAll(FROM_THE_ROOM, '')
  const reached = [text()]
  for (const step of steps) {
    step(opened)
    made.arrive?.()
    if (text() !== reached.at(-1)) reached.push(text())
  }
  const undone = [text()]
  while (undoEdit(opened)) if (text() !== undone[0]) undone.unshift(text())
  opened.destroy()
  view = null
  return { reached, undone }
}

describe.each(Object.keys(NOTE_KINDS) as (keyof typeof NOTE_KINDS)[])('One undo in %s', (kind) => {
  test('takes back a run of typing, and a run of deleting with it', () => {
    const erased: Step = (one) =>
      one.dispatch({ changes: { from: head(one) - 1, to: head(one) }, userEvent: 'delete.backward' })
    const { undone } = stepsOf(kind, 'two', [typed('x'), typed('y'), typed('z'), erased])
    expect(undone).toEqual(['two', 'twoxy'])
  })
  test('takes back one command, and neither the one before it nor the words typed around it', () => {
    const changing = new Set<string>()
    for (const [name, command] of COMMANDS)
      for (const doc of NOTES) {
        const { reached, undone } = stepsOf(kind, doc, [typed('x'), command, command, typed('y')])
        if (reached.length < 4) continue
        expect(undone, `${name} in ${JSON.stringify(doc)}`).toEqual(reached)
        changing.add(name)
      }
    expect(changing.size).toBeGreaterThan(45)
  })
  test.each(['edit.sort-lines', 'edit.reverse-lines'])('is not one for %s on lines that stay as they are', (id) => {
    const command = COMMANDS.find(([name]) => name === id)?.[1]
    expect(command).toBeDefined()
    const selected: Step = (one) =>
      one.dispatch({ selection: EditorSelection.range(0, one.state.doc.length), userEvent: 'select' })
    const writes: Step = (one) => {
      const { doc } = one.state
      command?.(one)
      expect(one.state.doc).toBe(doc)
    }
    const doc = '- two\n- two'
    const { undone } = stepsOf(kind, doc, [selected, writes])
    expect(undone).toEqual([doc])
  })
})
test.each([
  ['Z', true, 'redo'],
  ['z', true, 'redo'],
  ['z', false, 'undo'],
  ['Z', false, 'undo'],
])('Ctrl and %j, Shift held %j, is %s whether Caps Lock is on or not', (key, shiftKey, wanted) => {
  const ran: string[] = []
  const says = (word: string) => () => ran.push(word) > 0
  const keys = [
    { key: 'Ctrl-z', run: says('undo') },
    { key: 'Ctrl-Shift-z', run: says('redo') },
  ]
  view = new EditorView({ extensions: keymap.of(keys) })
  press(view, key, { ctrlKey: true, shiftKey, keyCode: 90 })
  expect(ran).toEqual([wanted])
})
test('One undo takes back an answer that came in pieces, and not the words typed elsewhere meanwhile', async () => {
  const doc = 'two\n\n```ai\nask\n```'
  setAiRunner((ask) => {
    ask.started('m')
    for (const piece of ['Herons', ' stand', ' still. ']) ask.wrote(piece)
    return Promise.resolve()
  })
  const opened = createEditor({ parent: document.body, shared: new SharedDoc(doc) })
  view = opened
  ensureSyntaxTree(opened.state, doc.length, 10_000)
  opened.dispatch({ selection: EditorSelection.cursor(3), userEvent: 'select' })
  typed('x')(opened)
  const fence = aiFenceAt(opened.state, doc.indexOf('ask') + 1)
  expect(fence && askAiFence(opened, fence)).toBe(true)
  await vi.waitFor(() => expect(opened.state.doc.toString()).toContain('Herons stand still.\n'))
  setAiRunner(null)
  undoEdit(opened)
  expect(opened.state.doc.toString()).toBe(doc.replace('two', 'twox'))
  undoEdit(opened)
  expect(opened.state.doc.toString()).toBe(doc)
})
