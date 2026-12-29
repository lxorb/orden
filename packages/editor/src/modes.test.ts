// @vitest-environment jsdom
import { ensureSyntaxTree, language, syntaxTree } from '@codemirror/language'
import {
  type EditorState,
  type Extension,
  type StateCommand,
  StateEffect,
  type TransactionSpec,
} from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test, vi } from 'vitest'
import { noteState, noteView, shown } from '../test/notes'
import { parsed } from '../test/parsed'
import { insertHorizontalRule, setHeading } from './commands'
import { toggleWrap } from './marking'
import { editorState } from './editor'
import { external } from './external'
import { blockDecorations } from './live-preview'
import { buildDecorations } from './live-preview/decorate'
import { clearFormatting } from './marks'
import { modeEffects, type ModeSettings, setModes, setReadOnlyMode, setSourceMode } from './modes'
import { reformatDocument } from './reformat'
import { modalEditing } from './vim-mode'

const between = (state: EditorState, drawn: { between: ReturnType<typeof buildDecorations>['atomic']['between'] }) => {
  const out: string[] = []
  drawn.between(0, state.doc.length, (from, to) => void out.push(state.doc.sliceString(from, to)))
  return out
}
const concealed = (state: EditorState) => between(state, buildDecorations(state).atomic)
const rendered = (state: EditorState) => between(state, state.field(blockDecorations).decorations)
const previewed = (view: EditorView) => view.state.field(blockDecorations, false) !== undefined
const TABLE = '| a | b |\n| --- | --- |\n| 1 | 2 |'
test.each([
  ['words on a touch screen', 5, 'a‸', 'sentences', 'on'],
  ['words without one', 0, 'a‸', 'sentences', 'off'],
  ['a block of code', 5, '```\na‸\n```', 'off', 'off'],
  ['code in a line', 5, 'a `b‸`', 'off', 'off'],
  ['a formula', 5, '$$\na‸\n$$', 'off', 'off'],
  ['properties', 5, '---\na: b‸\n---', 'off', 'off'],
  ['words with Vim keys', 5, 'a‸', 'off', 'off', modalEditing],
])(
  'the keyboard gives %s capitals and corrections',
  (_, maxTouchPoints, marked, capitals, corrections, more: Extension = []) => {
    vi.stubGlobal('navigator', { maxTouchPoints })
    const view = noteView(marked)
    view.dispatch({ effects: StateEffect.appendConfig.of(more) })
    vi.unstubAllGlobals()
    expect(view.contentDOM.getAttribute('autocapitalize')).toBe(capitals)
    expect(view.contentDOM.getAttribute('autocorrect')).toBe(corrections)
  },
)
describe('read-only mode', () => {
  test('takes the writing surface away, and gives it back', () => {
    const view = noteView('# Note')
    for (const on of [true, false]) {
      setReadOnlyMode(view, on)
      expect(view.state.readOnly).toBe(on)
      expect(view.contentDOM.getAttribute('contenteditable')).toBe(String(!on))
      expect(view.dom.classList.contains('orden-read-only')).toBe(on)
    }
    view.dispatch({ changes: { from: 0, insert: 'A ' }, userEvent: 'input.type' })
    expect(view.state.doc.toString()).toBe('A # Note')
  })
  test.each([
    ['**bo‸ld**', concealed, ['**', '**']],
    ['# Ti‸tle', concealed, ['# ']],
    [TABLE.replace('a', 'a‸'), rendered, [TABLE]],
  ])('draws %j with the caret in it, and gives the source back', (marked, drawn, wanted) => {
    const view = noteView(marked)
    for (const on of [false, true, false]) {
      setReadOnlyMode(view, on)
      expect(drawn(view.state)).toEqual(on ? wanted : [])
    }
  })
  test('is never on with source mode: each takes the other off', () => {
    const view = noteView(TABLE)
    setSourceMode(view, true)
    expect(previewed(view)).toBe(false)
    setReadOnlyMode(view, true)
    expect([previewed(view), view.state.readOnly]).toEqual([true, true])
    setSourceMode(view, true)
    expect([previewed(view), view.state.readOnly]).toEqual([false, false])
  })
  const locked = () => noteState('# Note', { readOnly: true })
  test.each<TransactionSpec>([
    { changes: { from: 0, insert: 'x' }, userEvent: 'input.type' },
    { changes: { from: 2, to: 6, insert: 'Read' } },
    { changes: { from: 0, insert: 'x' }, userEvent: 'input.paste' },
    { changes: { from: 0, insert: 'x' }, userEvent: 'input.drop' },
    { changes: { from: 0, to: 6 }, userEvent: 'delete.selection' },
    { changes: { from: 0, to: 6 }, userEvent: 'move.drop' },
  ])('lets no %j through', (spec) => {
    expect(locked().update(spec).newDoc.toString()).toBe('# Note')
  })
  test('lets a note arriving from outside through', () => {
    const arriving = { changes: { from: 0, to: 6, insert: '# Elsewhere' }, annotations: external.of(true) }
    expect(locked().update(arriving).newDoc.toString()).toBe('# Elsewhere')
  })
  test.each<[string, StateCommand]>([
    ['bold', toggleWrap('**')],
    ['a heading', setHeading(2)],
    ['a rule', insertHorizontalRule],
    ['clearing the marks', clearFormatting],
    ['tidying up', reformatDocument],
  ])('lets %s write nothing', (_name, command) => {
    let state = locked()
    command({ state, dispatch: (transaction) => (state = transaction.state) })
    expect(state.doc.toString()).toBe('# Note')
  })
})
test('the modes the stylesheet draws hand their class to the editor, each its own, and take it back', () => {
  const view = noteView('# Note')
  const modes = [
    ['numbers', 'orden-numbered'],
    ['lineNumbers', 'orden-line-numbers'],
    ['rtl', 'orden-rtl'],
  ] as const
  const worn = () => modes.map(([, name]) => view.dom.classList.contains(name))
  expect([worn(), view.contentDOM.dir]).toEqual([[false, false, false], 'ltr'])
  for (const [mode] of modes) setModes(view, { [mode]: true })
  expect([worn(), view.contentDOM.dir]).toEqual([[true, true, true], 'rtl'])
  setModes(view, { numbers: false })
  expect(worn()).toEqual([false, true, true])
  setModes(view, { rtl: false })
  expect([worn(), view.contentDOM.dir]).toEqual([[false, true, false], 'ltr'])
})
test('equation numbers take effect at once', () => {
  const view = noteView('$$\nx = 1\n$$\n\ntail‸\n')
  const before = view.state.field(blockDecorations)
  setModes(view, { equationNumbers: true })
  expect(view.state.field(blockDecorations)).not.toBe(before)
})
describe('numbered headings', () => {
  function numbers(doc: string, from = 0, on = true): string[] {
    const view = noteView(doc)
    setModes(view, { numbers: true })
    if (!on) setModes(view, { numbers: false })
    const state = parsed(view.state)
    const out: string[] = []
    const { decorations } = buildDecorations(state, [{ from, to: state.doc.length }])
    decorations.between(from, state.doc.length, (at, _to, { spec }) => {
      const number = (spec.attributes as Record<string, string> | undefined)?.['data-heading-number']
      if (number) out.push(`${number} ${state.doc.lineAt(at).text}`)
    })
    return out
  }
  test('count on from the heading above, past a code fence, and go when turned off', () => {
    const doc = '# A\n## B\n```md\n# Not one\n```\n## C\n### D\n# E\n## F\n'
    expect(numbers(doc)).toEqual(['1 # A', '1.1 ## B', '1.2 ## C', '1.2.1 ### D', '2 # E', '2.1 ## F'])
    expect(numbers(doc, 0, false)).toEqual([])
  })
  test('show the place in the whole note far down a long one', () => {
    const doc = Array.from({ length: 300 }, (_, at) => `# Part ${at + 1}\n\n## Under ${at + 1}\n`).join('\n')
    expect(numbers(doc, doc.indexOf('# Part 300'))).toEqual(['300 # Part 300', '300.1 ## Under 300'])
  })
})
const DEFAULTS: ModeSettings = {
  source: false,
  readOnly: false,
  quietMarks: false,
  punctuation: true,
  numbers: false,
  lineNumbers: false,
  rtl: false,
  equationNumbers: false,
  spellcheck: false,
  closeBrackets: true,
  vim: false,
}
const note = (parts: number): string =>
  Array.from({ length: parts }, (_, at) => `## Part ${at}\n\nSome **bold**, *italic* and a [[link]].\n`).join('\n')
const SHORT = note(1000)
const LONG = note(16_000)
const opened = (doc: string, settings: Partial<ModeSettings> = {}): EditorState =>
  editorState({ doc }).update({ effects: modeEffects({ ...DEFAULTS, ...settings }) }).state
const hasParser = (state: EditorState): boolean => state.facet(language) !== null
test('every mode set again keeps the parse and what is drawn at the far end', () => {
  const before = parsed(opened(SHORT))
  const after = before.update({ effects: modeEffects({ ...DEFAULTS, numbers: true }) }).state
  expect(syntaxTree(after)).toBe(syntaxTree(before))
  const far = [{ from: SHORT.length - 400, to: SHORT.length }]
  const again = before.update({ effects: modeEffects(DEFAULTS) }).state
  const drawn = buildDecorations(before, far).decorations.size
  expect(drawn).toBeGreaterThan(0)
  expect(buildDecorations(again, far).decorations.size).toBe(drawn)
})
describe('a note too long to parse', () => {
  test('is built with no parser, keeps every word, and gets none by a mode or by typing', () => {
    for (const state of [
      editorState({ doc: LONG }),
      opened(LONG, { numbers: true }),
      opened(LONG).update({ changes: { from: 0, insert: 'x' } }).state,
    ]) {
      expect(hasParser(state)).toBe(false)
      ensureSyntaxTree(state, state.doc.length, 10_000)
      expect(syntaxTree(state).length).toBe(0)
      expect(state.doc.toString().endsWith(LONG)).toBe(true)
    }
  })
  test('is one that grew past the size, and no longer one that was cut back', () => {
    const short = opened(SHORT)
    expect(hasParser(short)).toBe(true)
    const grown = short.update({ changes: { from: SHORT.length, insert: LONG } }).state
    expect(hasParser(grown)).toBe(false)
    const cut = grown.update({ changes: { from: SHORT.length, to: grown.doc.length } }).state
    expect(hasParser(cut)).toBe(true)
    expect(shown(cut)).toContain(SHORT)
  })
})
