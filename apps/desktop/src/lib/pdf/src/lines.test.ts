// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { byWord, layLines } from './api'

type Content = Parameters<typeof layLines>[0]
const FINE = 4
const WIDE = 50
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (text: string) => ({
      width: text.length * WIDE,
      fontBoundingBoxAscent: 80,
      fontBoundingBoxDescent: 20,
    }),
  } as unknown as CanvasRenderingContext2D)
})
afterEach(() => vi.restoreAllMocks())
const word = (str: string, x: number, y: number, width: number, more: object = {}) => ({
  str,
  dir: 'ltr',
  width,
  height: 10,
  transform: [10, 0, 0, 10, x, y],
  fontName: 'f1',
  hasEOL: false,
  ...more,
})
function laid(...items: object[]) {
  const layer = document.createElement('div')
  const content = { items, styles: { f1: { fontFamily: 'serif', vertical: false } }, lang: null } as unknown as Content
  const spans = layLines(content, [1, 0, 0, -1, 0, 800], 1, layer)
  return { layer, spans, lines: [...layer.querySelectorAll<HTMLElement>(':scope > div')] }
}
test('the words of a line share one box, however many they are, and none of them is placed or turned on its own', () => {
  const words = Array.from({ length: 300 }, (_one, at) => word('ab', 40 + at * 12, 700, 10))
  const { layer, spans, lines } = laid(...words, word('next', 40, 680, 20))
  expect(spans).toHaveLength(301)
  expect(lines).toHaveLength(2)
  for (const span of spans) expect(span.style.position + span.style.transform + span.style.rotate).toBe('')
  expect(layer.style.transform).toBe(`scale(${1 / FINE})`)
})
test('a word begins where the paper has it, and a line is as wide as on the paper', () => {
  const { spans, lines } = laid(word('ab', 40, 700, 12), word('cd', 60, 700, 12))
  const { left, top, lineHeight } = lines[0]!.style
  expect([left, top, lineHeight, spans[0]!.style.fontSize].map(Number.parseFloat)).toEqual(
    [40, 92, 10, 12].map((one) => one * FINE),
  )
  expect(spans.map((one) => Number.parseFloat(one.style.marginLeft))).toEqual([Number.NaN, 8 * FINE])
})
test('each word of a run stands where the paper has it and is as wide as there, whatever the widths of its letters here', () => {
  const run = word('abc de f', 40, 700, 80, { words: [0, 30, 34, 60, 70, 80], hasEOL: true })
  const parts = byWord([run])
  expect(parts.map((one) => 'str' in one && [one.str, one.transform[4], one.width, one.hasEOL])).toEqual([
    ['abc', 40, 30, false],
    [' ', 70, 4, false],
    ['de', 74, 26, false],
    [' ', 100, 10, false],
    ['f', 110, 10, true],
  ])
  const { spans } = laid(...parts)
  const wide = spans.map(({ style, textContent }) => {
    const [size, apart] = [style.fontSize, style.letterSpacing].map(Number.parseFloat) as [number, number]
    return Math.round((textContent.length * ((size * WIDE) / 100 + apart)) / FINE)
  })
  expect(wide).toEqual([30, 4, 26, 10, 10])
  expect(byWord([word('no places', 0, 0, 9)])).toHaveLength(1)
})
test('a gap between two columns, a space or not, parts them, and does not stretch the words beside it', () => {
  const { spans, lines } = laid(word('ab', 0, 700, 10), word(' ', 10, 700, 300), word('cd', 310, 700, 10))
  expect(Number.parseFloat(spans[0]!.style.fontSize)).toBe(10 * FINE)
  expect(lines.map((one) => Number.parseFloat(one.style.left))).toEqual([0, 310 * FINE])
})
test('a line ends where the paper says, where the height changes and where the words are turned', () => {
  const up = { transform: [0, 10, -10, 0, 100, 400] }
  const { layer, spans, lines } = laid(
    word('one', 0, 700, 15, { hasEOL: true }),
    word('', 0, 690, 0, { hasEOL: true }),
    { type: 'beginMarkedContent' },
    word('two', 0, 680, 15),
    word('2', 16, 684, 5),
    word('up', 100, 400, 10, up),
    word('on', 100, 412, 10, { transform: [0, 10, -10, 0, 100, 412] }),
    word('by', 113, 400, 10, { transform: [0, 10, -10, 0, 113, 400] }),
    word('flat', -390, 687, 10),
  )
  expect(lines.map((one) => one.textContent)).toEqual(['one', 'two', '2', 'upon', 'by', 'flat'])
  expect(layer.querySelectorAll('br')).toHaveLength(2)
  expect(spans.map((one) => one.textContent)).toEqual(['one', '', 'two', '2', 'up', 'on', 'by', 'flat'])
  expect(lines.map((one) => one.style.rotate)).toEqual(['', '', '', '-1.5708rad', '-1.5708rad', ''])
  expect(Number.parseFloat(spans[5]!.style.marginLeft)).toBe(2 * FINE)
})
