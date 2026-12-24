// @vitest-environment jsdom
import { renderMarkdown } from '@orden/markdown'
import { beforeAll, expect, test } from 'vitest'
import '@orden/markdown/eager'
import { noteView } from '../../test/notes'

beforeAll(() => {
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 800, 20)
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => undefined
  Element.prototype.setPointerCapture = () => undefined
  Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', { configurable: true, get: () => 800 })
})
function dragged(note: string, by: number, end = 'pointerup'): string {
  const view = noteView(note)
  const handle = view.contentDOM.querySelector('.orden-image-handle[data-corner="se"]')
  expect(handle).not.toBeNull()
  for (const [type, clientX] of [
    ['pointerdown', 800],
    ['pointermove', 800 + by],
    [end, 800 + by],
  ] as const)
    handle?.dispatchEvent(new MouseEvent(type, { button: 0, bubbles: true, clientX }))
  return view.state.doc.toString()
}
const TWO = ['<img src="day-2.png"', '<img src="day-3.png"']
test.each([
  ['![](day-1.png)\n![](day-2.png)\n![](day-3.png)', TWO],
  ['![Before > after](day-1.png)\n![](day-2.png)\n![](day-3.png)', TWO],
  ['![](chart.png)\n*Figure 1: [[Sales]] by month*', ['<em>Figure 1: Sales by month</em>']],
])('the first drag of a corner in %j resizes the picture and keeps what is under it', (pictures, kept) => {
  const written = dragged(`‸Intro\n\n${pictures}\n\nend`, -400)
  expect(written).toContain('zoom:50%')
  for (const one of kept) expect(renderMarkdown(written)).toContain(one)
})
test.each([
  [0, 'pointerup'],
  [1, 'pointerup'],
  [-200, 'pointercancel'],
])('a corner %i px from where it was pressed at its %s leaves a sized picture as it was', (by, end) => {
  const note = 'words\n\n![A cat|300](cat.png)\n\nend'
  expect(dragged(`${note}‸`, by, end)).toBe(note)
})
