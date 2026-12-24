// @vitest-environment jsdom
import { beforeAll, expect, test, vi } from 'vitest'
import '@orden/markdown/eager'
import { noteView } from '../../test/notes'
import { caretOffset, selectAtPoint } from './caret'

const LETTER = 10
let cell: HTMLElement
function letterAt(x: number): Range {
  const wanted = Math.round(x / LETTER)
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let passed = 0
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    range.setStart(node, Math.min(node.length, wanted - passed))
    if (wanted <= passed + node.length) break
    passed += node.length
  }
  return range
}
beforeAll(() => {
  Object.assign(document, { caretRangeFromPoint: letterAt })
})
test.each([
  ['between letters', '**Revenue** growth', 'Revenue gro', '**Revenue** gro'],
  ['between letters', 'see [the docs](https://x.test) first', 'see the docs fi', 'see [the docs](https://x.test) fi'],
  ['past the end', 'see [[Project plan]]', 'see Project plan    ', 'see [[Project plan]]'],
  ['past the end', 'run `npm install`', 'run npm install    ', 'run `npm install`'],
  ['past the end', 'read [the docs](https://x.test)', 'read the docs    ', 'read [the docs](https://x.test)'],
])('a click %s of the cell %j puts the caret there in its source', (_, source, upTo, before) => {
  const view = noteView(`intro\n\n| name | note |\n| - | - |\n| ${source} | plain |\n\nend\n‸`)
  cell = view.contentDOM.querySelector('td') as HTMLElement
  cell.tabIndex = 0
  expect(cell.textContent).toContain(upTo.trimEnd())
  expect(cell.textContent).not.toBe(source)
  for (const type of ['mousedown', 'mouseup', 'click'])
    cell.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: upTo.length * LETTER, clientY: 1 }),
    )
  expect(cell.textContent).toBe(source)
  const written = document.createRange()
  written.selectNodeContents(cell)
  const { focusNode, focusOffset } = window.getSelection()!
  written.setEnd(focusNode!, focusOffset)
  expect(written.toString()).toBe(before)
})
test('a press beside the cells is a press on the nearest one, and one on the scrollbar is not', () => {
  const view = noteView('intro‸\n\n| name | note |\n| - | - |\n| one | plain |\n\nend')
  const beside = view.contentDOM.querySelector<HTMLElement>('.orden-table-scroll')!
  for (const one of view.contentDOM.querySelectorAll('td')) one.tabIndex = 0
  cell = view.contentDOM.querySelector<HTMLElement>('td:last-child')!
  const height = vi.spyOn(beside, 'clientHeight', 'get').mockReturnValue(0)
  const press = () => beside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  expect(press()).toBe(true)
  height.mockReturnValue(20)
  expect(press()).toBe(false)
  expect(document.activeElement).toBe(cell)
})
test('a point that something else covers is the nearest place in the cell', () => {
  document.body.append((cell = document.createElement('div')))
  cell.textContent = 'grove valley'
  vi.spyOn(document as unknown as { caretRangeFromPoint: () => null }, 'caretRangeFromPoint').mockReturnValue(null)
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(function (this: Range) {
    return new DOMRect(this.startOffset * LETTER, 0, 0, 20)
  })
  const at = (x: number) => {
    selectAtPoint(cell, x, 10)
    return caretOffset(cell)
  }
  expect([at(0), at(5 * LETTER + 1), at(500)]).toEqual([0, 5, 12])
})
