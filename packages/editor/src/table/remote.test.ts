// @vitest-environment jsdom
import { forceParsing } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { createEditor } from '../editor'
import { SharedDoc } from '../shared'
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
  test.each([
    ['in a cell written in', true],
    ['in a cell only entered', false],
  ])('stays a table %s while another pane writes on the blank line the caret waits on', async (_, writes) => {
    const shared = new SharedDoc(TABLE)
    const view = note(shared)
    view.dispatch({ selection: { anchor: TABLE.indexOf('\nend') } })
    if (writes) typeInCell(view)
    else cellHolding(view, '1').focus()
    const at = shared.text.toString().indexOf('\nend')
    shared.edit([{ from: at, to: at, insert: '| 3 | 4 |' }])
    await settled()
    expect(cellHolding(view, '4')).toBeTruthy()
    expect(document.activeElement).toBe(firstCell(view))
    expect(firstCell(view)?.textContent).toBe(writes ? '1x' : '1')
    view.focus()
    expect(firstCell(view)).toBeNull()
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
