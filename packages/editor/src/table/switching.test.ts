// @vitest-environment jsdom
import { forceParsing } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import { beforeEach, expect, test } from 'vitest'
import { keptViews } from '../../test/views'
import { createEditor } from '../editor'
import { HeldState } from '../held'
import { SharedDoc } from '../shared'

const TABLE = 'words\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nend'
const TYPED = 'words\n\n| a   | b   |\n| --- | --- |\n| 1x  | 2   |\n\nend'
const open = keptViews()
beforeEach(() => {
  HTMLTableCellElement.prototype.focus = function (this: HTMLTableCellElement) {
    this.tabIndex = 0
    HTMLElement.prototype.focus.call(this)
  }
})
function typeInCell(view: EditorView) {
  forceParsing(view, view.state.doc.length, 10_000)
  const cell = view.dom.querySelector('td')
  if (!cell) throw new Error('no drawn cell')
  cell.focus()
  cell.textContent = '1x'
  cell.dispatchEvent(new InputEvent('input', { bubbles: true }))
}
async function left(elsewhere: string, write: (view: EditorView) => void) {
  const first = new SharedDoc(TABLE)
  const second = new SharedDoc(elsewhere)
  const view = createEditor({ parent: document.body, shared: first, selection: { anchor: 0 } })
  open.push(view)
  write(view)
  const held = HeldState.left(first, view)
  view.destroy()
  const next = createEditor({ parent: document.body, shared: second })
  open.push(next)
  for (let round = 0; round < 3; round++) await Promise.resolve()
  const own = first.text.toString()
  expect([held.state.doc.toString(), second.text.toString(), next.state.doc.toString()]).toEqual([
    own,
    elsewhere,
    elsewhere,
  ])
  expect(document.activeElement?.closest('table')).toBeNull()
  return own
}
test.each([
  ['the same words', TABLE],
  ['a table in the same place', 'other\n\n| x | y |\n| --- | --- |\n| 7 | 8 |\n\nend'],
  ['other words', 'other words'],
])('words typed in a cell and left for a note with %s go to their own note, and the focus with them', async (_, to) => {
  expect(await left(to, typeInCell)).toBe(TYPED)
})
test.each([
  ['words typed', 'input'],
  ['a word half composed', 'compositionstart'],
])('a cell taken off the page with %s and entered again shows its words and takes more', (_, last) => {
  const view = createEditor({ parent: document.body, doc: TABLE, selection: { anchor: 0 } })
  open.push(view)
  typeInCell(view)
  const cell = view.dom.querySelector('td')
  cell?.dispatchEvent(new Event(last, { bubbles: true }))
  view.dom.remove()
  document.body.append(view.dom)
  cell?.focus()
  expect(cell?.textContent).toBe('1x')
  cell?.append('y')
  cell?.dispatchEvent(new InputEvent('input', { bubbles: true }))
  expect(view.state.doc.toString()).toBe(TYPED.replace('1x ', '1xy'))
})
test('words typed in a cell and words written around its table all stay when the note is left', async () => {
  const own = await left(TABLE, (view) => {
    view.dispatch({ changes: { from: 0, insert: 'more ' }, selection: { anchor: 5 } })
    typeInCell(view)
    view.dispatch({ changes: { from: view.state.doc.length, insert: '!' } })
  })
  expect(own).toBe(`more ${TYPED}!`)
})
