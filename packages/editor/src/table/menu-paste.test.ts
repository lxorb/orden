// @vitest-environment jsdom
import { beforeAll, expect, test, vi } from 'vitest'
import { noteView } from '../../test/notes'
import { selectIn } from './caret'
import { editableCellAt, flushTableEdits, pasteIntoCell } from './widget'

beforeAll(() => {
  Object.defineProperty(document, 'execCommand', { configurable: true, value: () => false })
})
function inCell(words: string, first = '1') {
  const view = noteView(`wo‸rds\n\n| a | b |\n| --- | --- |\n| ${first} | 2 |\n\nend`)
  const cells = [...view.dom.querySelectorAll<HTMLElement>('td')]
  for (const one of cells) one.tabIndex = 0
  const cell = cells.find((one) => one.textContent === words)!
  cell.focus()
  selectIn(cell, cell.textContent.length)
  return { view, cell, note: () => view.state.doc.toString() }
}
function paste(cell: HTMLElement, held: Record<string, string>) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { getData: (kind: string) => held[kind] ?? '' } })
  cell.dispatchEvent(event)
}
test('text pasted from the menu over a table cell lands in that cell, not at the note’s caret', () => {
  const { view, cell, note } = inCell('1')
  expect(editableCellAt(view, cell)).toBe(cell)
  expect(editableCellAt(view, view.contentDOM)).toBeNull()
  pasteIntoCell(cell, 'pasted | words')
  flushTableEdits()
  expect(note()).toMatch(/^words\n\n\|.*\n.*\n\| 1pasted \\\| words \| 2 +\|\n\nend$/)
})
test('cells of a sheet pasted into a table cell are in the cells from there on at once', () => {
  const { cell, note } = inCell('1')
  paste(cell, { 'text/plain': 'p1\tp2\np3\tp4' })
  expect(note()).toBe('words\n\n| a   | b   |\n| --- | --- |\n| p1  | p2  |\n| p3  | p4  |\n\nend')
})
test('a web table pasted into a table cell spreads the same way', async () => {
  const { cell, note } = inCell('2')
  paste(cell, {
    'text/html': '<table><tr><td>h1</td><td><a href="https://example.com">h2</a></td></tr></table>',
    'text/plain': 'h1 h2',
  })
  await expect.poll(note).toContain('| 1   | h1  | [h2](https://example.com) |')
  expect(note()).not.toContain('\t')
})
test.each([
  ['is in the cell', () => undefined],
  ['went to the next cell', (cell: HTMLElement) => (cell.nextElementSibling as HTMLElement).focus()],
  ['left the table', (cell: HTMLElement) => cell.blur()],
])('one web cell pasted into a table cell is written there when the caret %s', async (_where, go) => {
  const { cell, note } = inCell('1', '**1**')
  paste(cell, { 'text/html': '<table><tr><td>foo</td></tr></table>', 'text/plain': 'foo' })
  go(cell)
  await vi.waitFor(() => {
    flushTableEdits()
    expect(note()).toMatch(/^\| \*\*1\*\*foo +\| 2 +\|$/m)
  })
})
