import { expect, test } from 'vitest'
import { offsetIn, type Page, showOffset } from '../src/spot'

const box = { scrollTop: 0, scrollHeight: 6000, clientHeight: 0, getBoundingClientRect: () => ({ top: 0 }) }
const block = (from: number, line: number) => ({
  element: {
    getBoundingClientRect: () => ({ top: from * 10 - box.scrollTop }),
    scrollIntoView: () => (box.scrollTop = from * 10),
  },
  line,
  from,
})
const pageWith = (offsets: readonly number[]) =>
  ({
    element: { lastElementChild: { getBoundingClientRect: () => ({ bottom: 6000 - box.scrollTop }) } },
    text: 'x'.repeat(600),
    starts: offsets,
    blocks: offsets.map(block),
  }) as unknown as Page
test.each([
  [
    [0, 100, 260, 470],
    [0, 100, 180, 365, 470, 600],
  ],
  [
    [40, 100],
    [-40, 20, 40, 150],
  ],
  [[], [150]],
])('a page with blocks at %j shown at each of %j is at that place', (offsets, places) => {
  const host = box as unknown as HTMLElement
  for (const place of places) {
    showOffset(host, pageWith(offsets), place)
    expect(offsetIn(host, pageWith(offsets))).toBe(Math.max(0, place))
  }
})
