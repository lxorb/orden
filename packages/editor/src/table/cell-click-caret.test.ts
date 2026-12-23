// @vitest-environment jsdom
import { beforeAll, expect, test } from 'vitest'
import '@orden/markdown/eager'
import { noteView } from '../../test/notes'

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
  const { focusNode, focusOffset } = window.getSelection() as Selection
  written.setEnd(focusNode as Node, focusOffset)
  expect(written.toString()).toBe(before)
})
