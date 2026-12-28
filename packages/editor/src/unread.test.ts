// @vitest-environment jsdom
import { CompletionContext } from '@codemirror/autocomplete'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import {
  codeFolding,
  ensureSyntaxTree,
  foldEffect,
  StreamLanguage,
  syntaxTree,
  unfoldEffect,
} from '@codemirror/language'
import { javascript } from '@codemirror/legacy-modes/mode/javascript'
import { EditorSelection, EditorState, type StateCommand, Transaction, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { afterEach, expect, test, vi } from 'vitest'
import { moveBlockDown } from './block/commands'
import { upperCase } from './case'
import { closeFence, continueInCode, continueLists, insertTable, toggleTask } from './commands'
import { createEditor } from './editor'
import { foldAtCaret, foldHeadings, foldLines } from './fold'
import { joinLines } from './lines'
import { ordenMarkdownExtensions } from './markdown/extensions'
import { deleteMarkup, libraryKeymap } from './nodes'
import { tablesKeptApart } from './table/navigation'
import { tagCompletions } from './tags'
import { keepsStraightQuotes } from './typography'

Range.prototype.getClientRects = () => [] as unknown as DOMRectList
afterEach(() => {
  vi.restoreAllMocks()
})
const script = StreamLanguage.define(javascript)
const WORDS = 'Some *words* of a note.\n\n'.repeat(40)
const edit =
  (spec: (state: EditorState) => TransactionSpec): StateCommand =>
  ({ state, dispatch }) => {
    dispatch(state.update(spec(state)))
    return true
  }
const quote = edit((state) => {
  const { head } = state.selection.main
  return { changes: { from: head, insert: keepsStraightQuotes(state, head) ? '"' : '“' } }
})
const enter: StateCommand = (target) =>
  libraryKeymap.find((binding) => binding.key === 'Enter')?.run?.(target as unknown as EditorView) ?? false
const TABLE = '| a | b |\n| - | - |\n| 1 | 2 |'
function stateOf(written: string, read: boolean): EditorState {
  const [before = '', chosen = '', after] = written.split('|>')
  const doc = WORDS + (after === undefined ? before + chosen : before + chosen + after)
  const anchor = WORDS.length + before.length
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(anchor, after === undefined ? anchor : anchor + chosen.length),
    extensions: [
      markdown({ base: markdownLanguage, extensions: ordenMarkdownExtensions, codeLanguages: () => script }),
      codeFolding(),
      tablesKeptApart,
    ],
  })
  if (!read) return state
  ensureSyntaxTree(state, doc.length, Infinity)
  return state.update({}).state
}
function after(written: string, run: StateCommand, read: boolean) {
  if (!read) {
    let clock = 0
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000))
  }
  let state = stateOf(written, read)
  expect(syntaxTree(state).length === state.doc.length).toBe(read)
  const target = {
    get state() {
      return state
    },
    dispatch: (made: Transaction | TransactionSpec) => {
      const update = made instanceof Transaction ? made : state.update(made)
      expect(update.startState).toBe(state)
      state = update.state
    },
    focus: () => undefined,
  }
  run(target)
  vi.restoreAllMocks()
  const { anchor, head } = state.selection.main
  return { words: state.sliceDoc(WORDS.length), anchor, head, folds: foldLines(state) }
}
test('a letter typed at the end of a note not yet read does not wait for the note', () => {
  let clock = 0
  vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000))
  const doc = `${WORDS}# A\n\n${WORDS}\n\nend`
  const notes = {
    notes: [],
    files: [],
    path: null,
    source: () => 'names' as const,
    tags: [{ tag: 'a', notes: 1 }],
    read: () => Promise.resolve(null),
  }
  const view = createEditor({ parent: document.body, doc, selection: { anchor: doc.length }, notes })
  const { length } = syntaxTree(view.state)
  view.dispatch({ changes: { from: doc.length, insert: 'x' }, userEvent: 'input.type' })
  tagCompletions(new CompletionContext(view.state, doc.length + 1, false))
  view.dispatch({})
  expect(syntaxTree(view.state).length).toBeLessThanOrEqual(length + 100)
  expect(length).toBeLessThan(WORDS.length)
  view.destroy()
})
test('the handles and hinges of a note come with its reading', () => {
  let clock = 0
  vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000))
  const view = createEditor({ parent: document.body, doc: '# A\n\none\n\n# B\n\ntwo' })
  const drawn = () => view.dom.querySelectorAll('.orden-block-handle, .orden-fold-hinge').length
  expect(drawn()).toBeLessThan(6)
  vi.restoreAllMocks()
  ensureSyntaxTree(view.state, view.state.doc.length, Infinity)
  view.dispatch({})
  expect(drawn()).toBe(6)
  view.destroy()
})
test('a callout written shut folds once it is read, unless the reader has been in it', async () => {
  let clock = 0
  vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000))
  const shut = ['left', 'entered', 'opened', 'typed'].map((name) => `> [!NOTE]- ${name}\n> body of ${name}\n\n`)
  const doc = WORDS + shut.join('')
  const view = createEditor({ parent: document.body, doc })
  expect(foldLines(view.state)).toEqual([])
  view.dispatch({ selection: { anchor: doc.indexOf('body of entered') } })
  view.dispatch({ selection: { anchor: 0 } })
  view.dispatch({ changes: { from: doc.indexOf('body of typed'), insert: 'x' } })
  const range = { from: doc.indexOf('\n> body of opened'), to: doc.indexOf('\n\n> [!NOTE]- typed') }
  view.dispatch({ effects: foldEffect.of(range) })
  view.dispatch({ effects: unfoldEffect.of(range) })
  vi.restoreAllMocks()
  ensureSyntaxTree(view.state, view.state.doc.length, Infinity)
  view.dispatch({})
  view.scrollDOM.getBoundingClientRect = () => new DOMRect(0, 1e5)
  const kept = vi.spyOn(view, 'scrollSnapshot')
  await Promise.resolve()
  expect(foldLines(view.state)).toEqual([[81, 82]])
  expect(kept).toHaveBeenCalledOnce()
  view.destroy()
})
test.each<[string, string, StateCommand]>([
  ['Enter in an item', '1. a\n2. b|>\n\nend', continueLists],
  ['Enter in code of a quote', '> ```\n> a|>\n> ```', continueInCode],
  ['Enter in a block of code', '```js\nif (x) {|>\n```', enter],
  ['Enter after an opened fence', '```|>\n\nend\n\n```\ncode\n```', closeFence],
  ['Backspace after a mark', '- a\n- |>b\n\nend', deleteMarkup],
  ['a line joined to the item above', '- a|>\n- b\n\nend', joinLines],
  ['a box asked for over code and words', '|>```\na\n```\n\nb|>', toggleTask],
  ['capitals over an address', '|>see [this](http://a.b/c) now|>', upperCase],
  ['a heading moved down with what it holds', '# A|>\n\none\n\n# B\n\ntwo', moveBlockDown as unknown as StateCommand],
  ['a table put into a quote', '> a|>\n> b\n\nend', insertTable()],
  ['a quote mark in code', '```\na = |>\n```', quote],
  ['the words under a table brought to it', `${TABLE}\n|>\na |>b`, edit((state) => state.replaceSelection(''))],
  ['a heading folded', '# A|>\n\none\n\ntwo\n\n# B', foldAtCaret],
  ['every heading folded', '# A|>\n\none\n\ntwo\n\n# B\n\nthree', foldHeadings],
])('%s comes out in a note not yet read as it does in one that is', (_name, written, run) => {
  const read = after(written, run, true)
  expect(after(written, run, false)).toEqual(read)
  expect(read).not.toEqual(after(written, () => false, true))
})
