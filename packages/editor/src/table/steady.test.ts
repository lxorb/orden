// @vitest-environment jsdom
import { forceParsing } from '@codemirror/language'
import type { StateEffectType, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, expect, test, vi } from 'vitest'
import { carryIntoEditors, createEditor } from '../editor'
import { SharedDoc, undoEdit } from '../shared'
import { selectIn } from './caret'

const focused: (FocusOptions | undefined)[] = []
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  HTMLTableCellElement.prototype.focus = function (this: HTMLTableCellElement, options) {
    focused.push(options)
    this.tabIndex = 0
    HTMLElement.prototype.focus.call(this, options)
  }
})
const open: EditorView[] = []
const seen: Transaction[] = []
carryIntoEditors(EditorView.updateListener.of((update) => seen.push(...update.transactions)))
afterEach(() => {
  vi.restoreAllMocks()
  for (const view of open.splice(0)) view.destroy()
})
const DOC = `# Gym\n\n${Array.from({ length: 8 }, (_, n) => `set ${n}`).join('\n\n')}\n\n| day | lift |\n| --- | --- |\n| mon | 2 |\n| tue | 3 |\n\nend`
const scroll = (EditorView.scrollIntoView(0) as unknown as { type: StateEffectType<unknown> }).type
function typing(shared?: SharedDoc): { view: EditorView; cell: HTMLElement; scrolled: number[] } {
  const view = createEditor({
    parent: document.body,
    ...(shared ? { shared } : { doc: DOC }),
    selection: { anchor: 0 },
  })
  open.push(view)
  forceParsing(view, DOC.length, 10_000)
  const scrolled: number[] = []
  let top = 300
  Object.defineProperty(view.scrollDOM, 'scrollTop', {
    get: () => top,
    set: (value: number) => {
      scrolled.push(value)
      top = value
    },
  })
  const cell = [...view.dom.querySelectorAll<HTMLElement>('td')].find((one) => one.textContent === 'mon')
  if (!cell) throw new Error('the table drew no cell holding mon')
  cell.focus()
  return { view, cell, scrolled }
}
function type(cell: HTMLElement) {
  cell.textContent += 'x'
  selectIn(cell, cell.textContent.length)
  cell.dispatchEvent(new InputEvent('input', { bubbles: true }))
}
const besideTable = (view: EditorView) => view.state.doc.lineAt(view.state.selection.main.head).text === ''
test.each([
  ['', 0],
  [', on a machine too busy to read the note after each letter', 50],
])('typing in a cell moves the note caret beside the table once and never scrolls%s', (_, cost) => {
  const { view, cell, scrolled } = typing()
  let clock = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => (clock += cost))
  type(cell)
  expect(besideTable(view)).toBe(true)
  const from = seen.length
  for (let typed = 1; typed < 20; typed++) type(cell)
  expect(view.state.doc.toString()).toContain(`mon${'x'.repeat(20)}`)
  const made = seen.slice(from)
  expect(made.filter((one) => one.selection)).toEqual([])
  expect(made.filter((one) => one.scrollIntoView || one.effects.some((effect) => effect.is(scroll)))).toEqual([])
  expect(scrolled).toEqual([])
  expect(cell.contains(document.getSelection()?.focusNode ?? null)).toBe(true)
})
test('an undo in the note lands beside the table even when its caret was moved away while the cell held the focus', () => {
  const { view, cell } = typing()
  view.dispatch({ selection: { anchor: 0 } })
  type(cell)
  view.contentDOM.focus()
  undoEdit(view)
  expect(view.state.doc.toString()).toBe(DOC)
  expect(besideTable(view)).toBe(true)
  expect(view.state.selection.main.head).toBeGreaterThan(DOC.indexOf('| tue'))
})
test('a redraw while typing gives the cell its focus back without scrolling', async () => {
  const { view, cell } = typing()
  type(cell)
  const from = focused.length
  const at = view.state.doc.toString().indexOf(' 3 ')
  view.dispatch({ changes: { from: at, to: at + 3, insert: ' 3y' } })
  for (let round = 0; round < 3; round++) await Promise.resolve()
  expect(document.activeElement?.textContent).toBe('monx')
  expect(focused.slice(from)).toEqual([{ preventScroll: true }])
})
test('a row made by Enter in the last row takes the focus and scrolls to it', async () => {
  const { view } = typing()
  const last = [...view.dom.querySelectorAll<HTMLElement>('td')].find((one) => one.textContent === 'tue')
  if (!last) throw new Error('the table drew no cell holding tue')
  last.focus()
  const from = focused.length
  last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  for (let round = 0; round < 3; round++) await Promise.resolve()
  expect((document.activeElement as HTMLElement | null)?.dataset.row).toBe('2')
  expect(focused.slice(from)).toEqual([{ preventScroll: false }])
})
test('a table drawn anew while typing gives the cell its focus back without scrolling', async () => {
  const shared = new SharedDoc(DOC)
  const { view, cell } = typing(shared)
  type(cell)
  const from = focused.length
  shared.replace(shared.text.toString().replace('# Gym', '# Gym!').replace('end', 'end!'))
  for (let round = 0; round < 3; round++) await Promise.resolve()
  expect(view.dom.contains(cell)).toBe(false)
  expect(document.activeElement?.textContent).toBe('monx')
  expect(focused.slice(from)).toEqual([{ preventScroll: true }])
})
test.each([
  '| a | b |\n| -- | -- |\n| mon |\n| - | - |\n| 3 | 4 |',
  '> a | b\n> --- | ---\n> mon | 2',
  '> > a | b\n> > --- | ---\n> > mon | 2',
  '> > > a | b\n> > --- | ---\nmon | 2',
])('each letter typed in a cell of %j is written in it', (table) => {
  const doc = `top\n\n${table}\n\nend`
  const view = createEditor({ parent: document.body, doc, selection: { anchor: 0 } })
  open.push(view)
  forceParsing(view, doc.length, 10_000)
  const cell = [...view.dom.querySelectorAll<HTMLElement>('td')].find((one) => one.textContent === 'mon')
  cell?.focus()
  for (let typed = 0; typed < 3; typed++) {
    if (!(document.activeElement instanceof HTMLTableCellElement)) throw new Error('the cell lost the caret')
    type(document.activeElement)
  }
  expect(view.state.doc.toString()).toContain('monxxx')
})
