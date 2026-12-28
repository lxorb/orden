// @vitest-environment jsdom
import { forceParsing } from '@codemirror/language'
import { StateEffect } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { createEditor } from '../editor'
import { SharedDoc, undoEdit } from '../shared'
import { selectIn, selectionIn } from './caret'
import { flushTableEdits, tableMenuAt } from './widget'

const TABLE = 'words\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nend'
const TYPED = 'words\n\n| a   | b   |\n| --- | --- |\n| 1x  | 2   |\n\nend'
const open: EditorView[] = []
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  HTMLTableCellElement.prototype.focus = function (this: HTMLTableCellElement, options) {
    this.tabIndex = 0
    HTMLElement.prototype.focus.call(this, options)
  }
})
afterEach(() => {
  for (const view of open.splice(0)) view.destroy()
})
function note(shared?: SharedDoc): EditorView {
  const view = createEditor({
    parent: document.body,
    doc: TABLE,
    ...(shared ? { shared } : {}),
    selection: { anchor: TABLE.length },
  })
  open.push(view)
  forceParsing(view, TABLE.length, 10_000)
  return view
}
function cellHolding(view: EditorView, text: string): HTMLElement {
  const cell = [...view.dom.querySelectorAll<HTMLElement>('td')].find((one) => one.textContent === text)
  if (!cell) throw new Error(`the table drew no cell holding ${text}`)
  return cell
}
function typeInCell(view: EditorView) {
  const cell = cellHolding(view, '1')
  cell.focus()
  cell.textContent = '1x'
  cell.dispatchEvent(new InputEvent('input', { bubbles: true }))
}
function firstCell(view: EditorView): HTMLElement | null {
  return view.dom.querySelector<HTMLElement>('td[data-row="0"][data-column="0"]')
}
async function settled() {
  for (let round = 0; round < 3; round++) await Promise.resolve()
}
function replaced(view: EditorView, from: string, to: string) {
  const at = view.state.doc.toString().indexOf(from)
  view.dispatch({ changes: { from: at, to: at + from.length, insert: to } })
}
describe('a cell being typed in, while the note is edited elsewhere', () => {
  test('writes each word into the note as it is typed', () => {
    const shared = new SharedDoc(TABLE)
    note(shared)
    typeInCell(note(shared))
    expect(shared.text.toString()).toBe(TYPED)
  })
  test('keeps its words when another pane writes above the table', async () => {
    const shared = new SharedDoc(TABLE)
    const view = note(shared)
    typeInCell(view)
    shared.edit([{ from: 0, to: 0, insert: 'more ' }])
    await settled()
    expect(firstCell(view)?.textContent).toBe('1x')
    flushTableEdits()
    expect(shared.text.toString()).toBe(`more ${TYPED}`)
  })
  test('keeps its words and its caret when another cell is written', async () => {
    const view = note()
    typeInCell(view)
    replaced(view, '| 2   |', '| 2y  |')
    await settled()
    const cell = firstCell(view)
    expect(cell?.textContent).toBe('1x')
    expect(document.activeElement).toBe(cell)
    flushTableEdits()
    expect(view.state.doc.toString()).toBe(TYPED.replace('| 2   |', '| 2y  |'))
  })
  test('keeps its words when another pane writes above the table and in another cell', async () => {
    const shared = new SharedDoc(TABLE)
    const view = note(shared)
    typeInCell(view)
    const at = TYPED.indexOf('| 2   |') + 2
    shared.edit([
      { from: 0, to: 0, insert: 'more ' },
      { from: at, to: at + 1, insert: '2y' },
    ])
    await settled()
    expect(firstCell(view)?.textContent).toBe('1x')
    flushTableEdits()
    expect(shared.text.toString()).toBe('more words\n\n| a   | b   |\n| --- | --- |\n| 1x  | 2y  |\n\nend')
  })
  test('keeps its words and its row when another pane puts a row above it', async () => {
    const shared = new SharedDoc(TABLE)
    const view = note(shared)
    typeInCell(view)
    shared.replace(TYPED.replace('| --- | --- |\n', '| --- | --- |\n| 0 | 0 |\n'))
    await settled()
    flushTableEdits()
    expect(shared.text.toString()).toBe('words\n\n| a   | b   |\n| --- | --- |\n| 0   | 0   |\n| 1x  | 2   |\n\nend')
  })
  test('never puts its words into another table that took its place', async () => {
    const second = '| a | b |\n| --- | --- |\n| 1 | 3 |'
    const doc = `${TABLE}\n\n${second}\n`
    const shared = new SharedDoc(doc)
    const view = note(shared)
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: doc } })
    forceParsing(view, view.state.doc.length, 10_000)
    typeInCell(view)
    const now = shared.text.toString()
    shared.edit([{ from: now.indexOf('| a'), to: now.lastIndexOf('| a'), insert: '' }])
    await settled()
    flushTableEdits()
    expect(shared.text.toString()).toBe(`words\n\n${second}\n`)
  })
  test('keeps its words when another pane writes the whole table again, its widths too', async () => {
    const shared = new SharedDoc(TABLE)
    const view = note(shared)
    typeInCell(view)
    const from = TYPED.indexOf('| a')
    const to = TYPED.indexOf('\n\nend')
    shared.edit([{ from, to, insert: '| a   | b    |\n| --- | ---- |\n| 1x  | 2yyy |' }])
    await settled()
    expect(firstCell(view)?.textContent).toBe('1x')
    flushTableEdits()
    expect(shared.text.toString()).toBe('words\n\n| a   | b    |\n| --- | ---- |\n| 1x  | 2yyy |\n\nend')
  })
  test('keeps its words when the note is rewritten from above the table into it', async () => {
    const shared = new SharedDoc(TABLE)
    const view = note(shared)
    typeInCell(view)
    shared.replace(TYPED.replace('words', 'more words').replace('| 2   |', '| 2y  |'))
    await settled()
    flushTableEdits()
    expect(shared.text.toString()).toBe('more words\n\n| a   | b   |\n| --- | --- |\n| 1x  | 2y  |\n\nend')
  })
  test('never moves its words to a row above that only shares the cell it was typed in', async () => {
    const two = 'words\n\n| a | b |\n| --- | --- |\n| 0 | 0 |\n| 1 | 2 |\n\nend'
    const shared = new SharedDoc(two)
    const view = note(shared)
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: two } })
    forceParsing(view, view.state.doc.length, 10_000)
    typeInCell(view)
    const at = shared.text.toString().indexOf('| 1x')
    shared.edit([{ from: at, to: at, insert: '| 1 | 9 |\n' }])
    await settled()
    flushTableEdits()
    expect(shared.text.toString()).toBe(
      'words\n\n| a   | b   |\n| --- | --- |\n| 0   | 0   |\n| 1   | 9   |\n| 1x  | 2   |\n\nend',
    )
  })
  test('gives way to the other words when that very cell was written', async () => {
    const view = note()
    typeInCell(view)
    replaced(view, '| 1x  |', '| 1z  |')
    await settled()
    expect(firstCell(view)?.textContent).toBe('1z')
    flushTableEdits()
    expect(view.state.doc.toString()).toBe(TYPED.replace('| 1x  |', '| 1z  |'))
  })
  test.each([
    ['the words chosen', 0, 11, ''],
    ['the caret', 3, 3, ''],
    ['the caret, in a table drawn anew,', 3, 3, 'new '],
  ])('keeps %s among the letters another pane writes into that very cell', async (_, from, to, heading) => {
    const doc = TABLE.replace('| 1 |', '| candle iris |')
    const shared = new SharedDoc(doc)
    const view = createEditor({ parent: document.body, shared })
    open.push(view)
    forceParsing(view, doc.length, 10_000)
    const cell = cellHolding(view, 'candle iris')
    cell.focus()
    selectIn(cell, from, to)
    const at = doc.indexOf('andle')
    shared.edit([
      { from: doc.indexOf('a |'), to: doc.indexOf('a |'), insert: heading },
      { from: at, to: at, insert: 'xyz' },
    ])
    await settled()
    const now = document.activeElement as HTMLElement
    expect(now.textContent).toBe('cxyzandle iris')
    expect(selectionIn(now)).toEqual({ from: from && from + 3, to: to + 3 })
  })
  test('keeps its words and its caret when the note is changed above and below the table at once', async () => {
    const shared = new SharedDoc(TABLE)
    const view = note(shared)
    typeInCell(view)
    shared.replace(TYPED.replace('words', 'w').replace('end', 'end!'))
    await settled()
    flushTableEdits()
    expect(shared.text.toString()).toBe(TYPED.replace('words', 'w').replace('end', 'end!'))
    expect(document.activeElement).toBe(firstCell(view))
  })
  test.each([
    ['written in', 'a row', '| 3 | 4 |'],
    ['written in', 'words', 'more'],
    ['entered from that line', 'a row', '| 3 | 4 |'],
    ['entered from that line', 'words', 'more'],
  ])('%s, stays a cell when another pane writes %s on the blank line under the table', async (how, _what, said) => {
    const shared = new SharedDoc(TABLE)
    const view = note(shared)
    const under = () => shared.text.toString().indexOf('\n\nend') + 1
    view.dispatch({ selection: { anchor: under() } })
    if (how === 'written in') typeInCell(view)
    else cellHolding(view, '1').focus()
    shared.edit([{ from: under(), to: under(), insert: said }])
    await settled()
    const cell = firstCell(view)
    expect(document.activeElement).toBe(cell)
    if (cell?.textContent === '1') typeInCell(view)
    expect(document.activeElement).toBe(firstCell(view))
    flushTableEdits()
    expect(shared.text.toString()).toContain('| 1x ')
    view.dispatch({ selection: { anchor: shared.text.toString().indexOf('1x') } })
    expect(firstCell(view)).toBeNull()
  })
  test('stays drawn when a cell was left for another field and another pane writes under the table', async () => {
    const shared = new SharedDoc(TABLE)
    const view = note(shared)
    typeInCell(view)
    firstCell(view)?.blur()
    await settled()
    const under = shared.text.toString().indexOf('\n\nend') + 1
    shared.edit([{ from: under, to: under, insert: 'more' }])
    expect(firstCell(view)?.textContent).toBe('1x')
  })
  describe.each([
    ['a line', '**bold**', 2, 'bolder', '**bold'],
    ['a block', '$$\nbold\n$$', 3, 'end', 'bold'],
  ])('the caret of the note in %s', (_where, words, back, drawn, shown) => {
    test.each([
      ['the note is focused again', (view: EditorView) => view.focus()],
      ['its own last word there is undone from elsewhere', (view: EditorView) => undoEdit(view)],
    ])('is given back to its words when %s', async (_when, taken) => {
      const doc = `${TABLE}\n\n${words}`
      const shared = new SharedDoc(doc)
      const view = createEditor({ parent: document.body, shared, selection: { anchor: doc.length - back } })
      open.push(view)
      forceParsing(view, doc.length, 10_000)
      const last = () => [...view.dom.querySelectorAll('.cm-line')].map((one) => one.textContent).join('\n')
      let told: () => void = () => undefined
      view.dispatch({ effects: StateEffect.appendConfig.of(EditorView.updateListener.of(() => told())) })
      view.dispatch({ changes: { from: doc.length - back, insert: 'er' }, userEvent: 'input.type' })
      const cell = cellHolding(view, '1')
      await vi.dynamicImportSettled()
      cell.focus()
      shared.edit([{ from: 0, to: 0, insert: 'more ' }])
      expect(last()).toContain(drawn)
      expect(last()).not.toContain(shown)
      cell.blur()
      const next = new Promise<string>((done) => (told = () => done(last())))
      taken(view)
      expect(await next).toContain(shown)
    })
  })
  test('follows its words when the rows are put in another order', async () => {
    const two = 'words\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| 0 | 0 |\n\nend'
    const shared = new SharedDoc(two)
    const view = note(shared)
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: two } })
    forceParsing(view, view.state.doc.length, 10_000)
    typeInCell(view)
    const [head = '', rule = '', first = '', second = ''] = shared.text.toString().split('\n').slice(2)
    shared.replace(`words\n\n${[head, rule, second, first].join('\n')}\n\nend`)
    await settled()
    expect(document.activeElement?.textContent).toBe('1x')
    expect((document.activeElement as HTMLElement | null)?.dataset.row).toBe('1')
  })
})
describe('what is about to happen to a cell happens to that cell, wherever another pane has moved it', () => {
  const GRID = '| a   | b   |\n| --- | --- |\n| 1   | 2   |\n| 3   | 4   |'
  const ROW = GRID.replace('| 1 ', '| 0   | 0   |\n| 1 ')
  const COLUMN = '| z   | a   | b   |\n| --- | --- | --- |\n| 0   | 1   | 2   |\n| 0   | 3   | 4   |'
  const key = (held: KeyboardEventInit) =>
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...held }))
  const typed = () => {
    const cell = document.activeElement as HTMLElement
    cell.textContent += 'x'
    cell.dispatchEvent(new InputEvent('input', { bubbles: true }))
  }
  const picked = (cell: HTMLElement) => {
    cell.focus()
    selectIn(cell, 1)
    key({ key: 'ArrowRight', shiftKey: true })
    return () => key({ key: 'Delete' })
  }
  const chosen = (label: string) => (cell: HTMLElement) => {
    const entry = tableMenuAt(cell)?.entries.find((one) => one?.label === label)
    return () => entry?.run()
  }
  test.each([
    ['typing', ROW, (cell: HTMLElement) => (cell.focus(), typed), ROW.replace('| 3  ', '| 3x ')],
    ['emptying the picked cells', ROW, picked, ROW.replace('| 3   | 4   |', '|     |     |')],
    [
      'a chosen Delete column',
      COLUMN,
      chosen('Delete column'),
      '| z   | b   |\n| --- | --- |\n| 0   | 2   |\n| 0   | 4   |',
    ],
  ])('%s', async (_what, theirs, begin, wanted) => {
    const shared = new SharedDoc(`${GRID}\n\nend`)
    const view = createEditor({ parent: document.body, shared, selection: { anchor: shared.text.length } })
    open.push(view)
    forceParsing(view, shared.text.length, 10_000)
    const act = begin(cellHolding(view, '3'))
    shared.replace(`${theirs}\n\nend`)
    await settled()
    act()
    await settled()
    flushTableEdits()
    expect(shared.text.toString()).toBe(`${wanted}\n\nend`)
  })
})
test.each([
  ['', null, TABLE.indexOf('2') + 2],
  [', and more is written above at once', { from: 0, to: 0, insert: 'more ' }, TABLE.indexOf('2') + 2 + 'more '.length],
  [', and the rest of the note goes at once', { from: 3, to: TABLE.length + 1, insert: '' }, 3],
])('the caret stays in its words when another device breaks the table around them%s', async (_, then, caret) => {
  const shared = new SharedDoc(TABLE)
  const view = note(shared)
  const cell = cellHolding(view, '2')
  cell.focus()
  selectIn(cell, 1)
  shared.edit([{ from: TABLE.indexOf('---'), to: TABLE.indexOf('---') + 3, insert: 'gone' }])
  if (then) shared.edit([then])
  await settled()
  expect(view.hasFocus).toBe(true)
  expect(view.state.selection.main.head).toBe(caret)
})
