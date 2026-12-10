// @vitest-environment jsdom
import { forceParsing } from '@codemirror/language'
import { describe, expect, test } from 'vitest'
import '@orden/markdown/eager'
import { createEditor } from '../editor'
import { ordenMarkdownParser } from '../markdown/extensions'
import { parseTable, serializeTable, setCell } from './model'
import { keptViews } from '../../test/views'
import '../../test/table-loaded'

const SOURCE = [
  '| $|x|$       | b           |',
  '| ----------- | ----------- |',
  '| $\\|f\\|_\\infty$ | $a | b$ and c |',
  '| $5          | $10         |',
].join('\n')
describe('a | inside a formula in an editor table', () => {
  test('stays in its cell, and the table is written back unchanged', () => {
    const model = parseTable(SOURCE)
    expect(model?.header).toEqual(['$|x|$', 'b'])
    expect(model?.rows).toEqual([
      ['$\\|f\\|_\\infty$', '$a | b$ and c'],
      ['$5', '$10'],
    ])
    if (!model) throw new Error('no table')
    const written = serializeTable(model)
    expect(parseTable(written)).toEqual(model)
    expect(serializeTable(parseTable(written) ?? model)).toBe(written)
  })
  test('a typed formula keeps its bars, a bar outside one is escaped', () => {
    const model = parseTable(SOURCE)
    if (!model) throw new Error('no table')
    expect(setCell(model, 0, 1, '$|y|$ or a|b').rows[0]?.[1]).toBe('$|y|$ or a\\|b')
    expect(setCell(model, 0, 1, '$\\|y\\|$').rows[0]?.[1]).toBe('$\\|y\\|$')
  })
  test('the syntax tree sees one cell per formula, so a formula in the header still makes a table', () => {
    const tree = ordenMarkdownParser.parse(SOURCE)
    const named = (name: string) => {
      const found: string[] = []
      tree.iterate({
        enter: (node) => {
          if (node.name === name) found.push(SOURCE.slice(node.from, node.to))
        },
      })
      return found
    }
    expect(named('Table')).toHaveLength(1)
    expect(named('TableCell')).toEqual(['$|x|$', 'b', '$\\|f\\|_\\infty$', '$a | b$ and c', '$5', '$10'])
    expect(named('InlineMath')).toEqual(['$|x|$', '$\\|f\\|_\\infty$', '$a | b$'])
  })
  const open = keptViews()
  test('the drawn table has a formula in each of its cells', () => {
    const doc = `${SOURCE}\n\nend`
    const view = createEditor({ parent: document.body, doc, selection: { anchor: doc.length } })
    open.push(view)
    forceParsing(view, doc.length, 10_000)
    const drawn = [...view.dom.querySelectorAll('.orden-table th, .orden-table td')]
    expect(drawn).toHaveLength(6)
    expect(drawn.map((cell) => cell.querySelectorAll('.math-inline').length)).toEqual([1, 0, 1, 1, 0, 0])
    expect(drawn[5]?.textContent).toContain('$10')
  })
})
