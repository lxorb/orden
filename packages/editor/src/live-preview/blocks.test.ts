// @vitest-environment jsdom
import type { EditorState, TransactionSpec } from '@codemirror/state'
import '@orden/markdown/eager'
import { describe, expect, test } from 'vitest'
import { noteState } from '../../test/notes'
import { parsed } from '../../test/parsed'
import { setPeers } from '../carets'
import type { StateOptions } from '../editor'
import { external } from '../external'
import { blockDecorations } from './blocks'
import { setDragging } from './dragging'
import { keptCoverEffect } from './kept-cover'
import { ChartWidget, DiagramWidget, MathWidget } from './render'

function widgets(state: EditorState) {
  const found: { text: string; widget: unknown; block: boolean }[] = []
  state.field(blockDecorations).decorations.between(0, state.doc.length, (from, to, value) => {
    const { widget, block } = value.spec as { widget?: unknown; block?: boolean }
    found.push({ text: state.sliceDoc(from, to), widget, block: block === true })
  })
  return found
}
const drawn = (state: EditorState) => widgets(state).map((one) => one.text)
const after = (state: EditorState, ...specs: TransactionSpec[]) =>
  specs.reduce((now, spec) => parsed(now.update(spec).state), state)
const TABLE = '| a | b |\n| - | - |\n| 1 | 2 |'
const MATHS = '$$\nx = 1\n$$'
const DIAGRAM = '```mermaid\ngraph TD\n```'
const indented = (block: string, by: string) => block.replaceAll('\n', `\n${by}`)
describe('what is drawn in place of its source', () => {
  test.each<[string, string, boolean]>([
    [`one **two**\n\n${TABLE}`, TABLE, true],
    [`- item\n\n  ${indented(TABLE, '  ')}`, `  ${indented(TABLE, '  ')}`, true],
    [`> ${indented(TABLE, '> ')}`, indented(TABLE, '> '), false],
    [DIAGRAM, DIAGRAM, true],
    [`> ${indented(DIAGRAM, '> ')}`, indented(DIAGRAM, '> '), false],
    [`- item\n\n  ${indented(DIAGRAM, '  ')}`, `  ${indented(DIAGRAM, '  ')}`, true],
    ['[toc]\n\n# One', '[toc]', true],
    ['What it covers.\n[toc]\nThe plan for this week\n\n# One', '[toc]', true],
  ])('%j draws %j, as a block of its own: %s', (note, text, block) => {
    const found = widgets(noteState(`${note}\n\nend‸`))
    expect(found.map((one) => [one.text, one.block])).toEqual([[text, block]])
  })
  test.each([
    ['one **two** [three](four) `five`'],
    [`- ${indented(TABLE, '  ')}`],
    ['```js\nlet x = 1\n```'],
    ['---\ntitle: A note\ntags: [one]\n---\n\n# Head'],
  ])('%j stays as written', (note) => {
    expect(drawn(noteState(`${note}\n\nend‸`))).toEqual([])
  })
  test.each([
    ['$$x$$', '$$x$$'],
    ['$$\nx\n$$', '$$\nx\n$$'],
    ['> Let $t$.\n> $$x$$\n> So.', '$$x$$'],
    ['> Proof\n> $$\n> x\n> $$', '$$\n> x\n> $$'],
    ['> [!proof] Beweis\n> $$\n> x\n> $$', '$$\n> x\n> $$'],
    ['> > $$\n> > x\n> > $$', '$$\n> > x\n> > $$'],
    ['- Proof\n  $$x$$\n- next', '$$x$$'],
    ['- $$x$$', '$$x$$'],
    ['1. Proof\n   $$\n   x\n   $$', '$$\n   x\n   $$'],
    ['- $$\nx\n$$', '$$\nx\n$$'],
    ['- item\n  > $$\n  > x\n  > $$', '$$\n  > x\n  > $$'],
  ])('the formula of %j is drawn without what holds it', (note, text) => {
    const [found, ...more] = widgets(noteState(`${note}\n\nend‸`))
    expect(more).toEqual([])
    expect(found?.text).toBe(text)
    expect((found?.widget as MathWidget).tex).toBe('x')
    expect((found?.widget as MathWidget).eq(new MathWidget('x', true))).toBe(true)
  })
  test('a press on it goes to the editor, but for maths in a row of words', () => {
    for (const widget of [new MathWidget('x', true), new DiagramWidget('graph TD', 'mermaid'), new ChartWidget('a, 1')])
      expect(widget.pressedThrough).toBe(true)
    expect(new MathWidget('E', false).pressedThrough).toBe(false)
  })
})
describe('the source shows', () => {
  test.each([
    ['$$x = 1$$'],
    ['$$x = 1$$  '],
    [MATHS],
    [`${MATHS} `],
    [DIAGRAM],
    [`${DIAGRAM} `],
    [TABLE],
    [`${TABLE} `],
    ['[toc]'],
    ['[toc] '],
  ])('of %j wherever the caret is put in it, and goes with the caret', (block) => {
    const note = `intro\n\n${block}\n\n# One\n\ntail`
    const from = note.indexOf(block)
    for (let at = from; at <= from + block.length; at++) {
      const inside = after(noteState(note), { selection: { anchor: at } })
      expect(drawn(inside), `at ${at - from}`).toEqual([])
      for (const away of [from - 2, note.length])
        expect(drawn(after(inside, { selection: { anchor: away } }))).toEqual([block])
    }
  })
  const OPENED = [`${TABLE}\n\ntail`, `${MATHS}\n\ntail`, `${DIAGRAM}\n\ntail`, '[toc]\n\n# One']
  test.each([...OPENED, `${TABLE}\n\n${'prose with **emphasis**.\n\n'.repeat(300)}`])(
    'not for the caret %j opens with',
    (note) => {
      const opened = noteState(note)
      const swapped = { changes: { from: 0, to: 1, insert: note }, annotations: external.of(true) }
      const states = [
        opened,
        after(opened, { selection: opened.selection }),
        after(noteState('x'), swapped),
        after(noteState('x'), { effects: setDragging.of(true) }, swapped),
      ]
      for (const state of states) expect(widgets(state)).toHaveLength(1)
      expect(drawn(after(opened, { selection: { anchor: 1 } }))).toEqual([])
    },
  )
  test('nor for a caret a long note is reopened inside it with', () => {
    const doc = `${'prose with **emphasis**.\n\n'.repeat(300)}${TABLE}\n\ntail`
    const options: StateOptions = { selection: { anchor: doc.indexOf('| a') } }
    expect(drawn(noteState(doc, options))).toEqual([TABLE])
  })
  test.each([
    [{ effects: setPeers.of([{ id: 2, name: 'Ana', colour: '#c33', head: 1, anchor: 1 }]) }],
    [{ changes: { from: 0, insert: 'more ' } }],
  ])('on while someone else moves or types, %#', (spec) => {
    const state = noteState(`Intro\n\n$$\nx ‸= 1\n$$\n\n${TABLE}\n\nend`)
    expect(drawn(after(state, { ...spec, annotations: external.of(true) }))).toEqual([TABLE])
  })
})
test.each([TABLE, MATHS, DIAGRAM])('a selection dragged over %j lets it change once, on the way up', (block) => {
  const note = `one two three\n\n${block}`
  let state = after(noteState(note), { effects: setDragging.of(true) })
  for (const head of [note.length - 2, 4, note.length - 2]) {
    state = state.update({ selection: { anchor: 0, head }, userEvent: 'select.pointer' }).state
    expect(drawn(state)).toEqual([block])
  }
  expect(drawn(after(state, { effects: setDragging.of(false) }))).toEqual(block === TABLE ? [TABLE] : [])
})
describe('a note cover', () => {
  const COVERED = '---\ntitle: Wide\ncover: wide.jpg\n---\n\n# Wide'
  const covers = (state: EditorState) =>
    widgets(state).map(({ widget }) => (widget as { cover: { src: string } }).cover.src)
  test('is drawn above the front matter that names it, wherever the caret is', () => {
    for (const marked of [COVERED, COVERED.replace('cover', 'co‸ver')])
      expect(covers(noteState(marked))).toEqual(['wide.jpg'])
  })
  test('is the one kept with the note first, and follows it', () => {
    const cover = { src: 'a.jpg', position: 40 }
    for (const note of ['# Wide', COVERED]) expect(covers(noteState(note, { cover }))).toEqual(['a.jpg'])
    const shown = after(noteState('# Wide', { cover: null }), { effects: keptCoverEffect(cover) })
    expect(covers(shown)).toEqual(['a.jpg'])
    expect(covers(after(shown, { effects: keptCoverEffect(null) }))).toEqual([])
  })
})
