import type { Tokens } from 'marked'
import { describe, expect, test } from 'vitest'
import './eager'
import { lexMarkdown, renderMarkdown } from './index'
import { dollarMaths } from './streamed'
import { barsEscaped, cellsOf } from './table-row'

const table = (row: string, head = '| a | b |') => `${head}\n|---|---|\n${row}\n`
const cells = (html: string) => [...html.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((one) => one[1] ?? '')
const texOf = (html: string) => [...html.matchAll(/data-tex="([^"]*)"/g)].map((one) => one[1])
describe('a | inside a formula in a table', () => {
  test.each([
    ['| $\\|f\\|_\\infty$ | 2 |', ['|f|_\\infty']],
    ['| $\\|a\\| + \\|b\\|$ and $\\|c\\|$ | 2 |', ['|a| + |b|', '|c|']],
    ['| $$\\|x\\|$$ | 2 |', ['|x|']],
    ['| **$a \\| b$** | `c` |', ['a | b']],
  ])('%j keeps the formula in its cell', (row, tex) => {
    const html = renderMarkdown(table(row))
    expect(cells(html)).toHaveLength(4)
    expect(texOf(html)).toEqual(tex)
  })
  test('a header with a formula is still a table', () => {
    const html = renderMarkdown(table('| 1 | 2 |', '| $x$ | $\\|y\\|$ |'))
    expect(cells(html)).toHaveLength(4)
    expect(texOf(html)).toEqual(['x', '|y|'])
  })
  test.each([
    ['| $5 | 10$ |', ['$5', '10$']],
    ['| $HOME | US$ |', ['$HOME', 'US$']],
    ['| $$5 | 10$$ |', ['$$5', '10$$']],
    ['| $5 | $10 |', ['$5', '$10']],
    ['| `$` | `$` |', ['<code>$</code>', '<code>$</code>']],
    ['| a \\| b | c |', ['a | b', 'c']],
    ['| `a|b` | c |', ['`a', 'b`']],
    ['| <b | c> |', ['&lt;b', 'c&gt;']],
    ['| [[a | b]] |', ['[[a', 'b]]']],
    ['|$5|$6|', ['$5', '$6']],
  ])('%j is two cells, whatever they hold', (row, body) => {
    expect(cells(renderMarkdown(table(row))).slice(2)).toEqual(body)
  })
  test('a chat answer’s table keeps \\(...\\) formulas whole too', () => {
    const html = renderMarkdown(dollarMaths(table('| \\(|x - x_i|\\) | $\\|f\\|_\\infty$ |')), { escapeHtml: true })
    expect(cells(html)).toHaveLength(4)
    expect(texOf(html)).toEqual(['|x - x_i|', '|f|_\\infty'])
  })
  test('exports read the same cells', () => {
    const [found] = lexMarkdown(table('| $5 \\| 10$ | $\\|y\\|$ \\| z |'))
    expect(found?.type).toBe('table')
    expect((found as Tokens.Table).rows[0]?.map((cell) => cell.text)).toEqual(['$5 | 10$', '$|y|$ | z'])
  })
  test('every bar without a backslash splits, and is the one that gets a backslash', () => {
    expect(cellsOf(' $5 | 10$ | a \\| b | `$` ')).toEqual([' $5 ', ' 10$ ', ' a \\| b ', ' `$` '])
    expect(barsEscaped('$|x|$ or a|b and $\\|y\\|$')).toBe('$\\|x\\|$ or a\\|b and $\\|y\\|$')
    expect(barsEscaped('a\\\\|b')).toBe('a\\\\\\|b')
  })
})
