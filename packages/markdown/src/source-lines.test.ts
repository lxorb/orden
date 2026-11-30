import { describe, expect, test } from 'vitest'
import { renderMarkdown } from './index'

const marks = (html: string): number[] => [...html.matchAll(/<!--line (\d+)-->/g)].map((one) => Number(one[1]))
describe('the source line of each block', () => {
  test('is marked before every block the note draws', () => {
    const source = '# Head\n\nOne line\nand more.\n\n$$\nx^2\n$$\n\n- a\n- b\n\n> [!note]- Folded\n> inside\n\nLast.\n'
    const html = renderMarkdown(source, { lines: true })
    expect(marks(html)).toEqual([0, 2, 5, 9, 12, 15])
    expect(html.indexOf('<!--line 0-->')).toBeLessThan(html.indexOf('<h1'))
  })
  test('counts the lines of the front matter it leaves out', () => {
    const html = renderMarkdown('---\ntags: [a]\n---\n\n# Head\n\nWords.\n', { lines: true })
    expect(marks(html)).toEqual([4, 6])
  })
  test('leaves footnotes in one list and marks nothing unasked', () => {
    const source = 'Words[^1] and more[^2].\n\n[^1]: One.\n[^2]: Two.\n'
    const html = renderMarkdown(source, { lines: true, footnotes: true })
    expect(html.match(/<section class="footnotes">/g)).toHaveLength(1)
    expect(renderMarkdown(source, { footnotes: true })).not.toContain('<!--line')
  })
})
