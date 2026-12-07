// @vitest-environment jsdom
import { ensureSyntaxTree, forceParsing } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { createEditor } from './editor'
import { keptViews } from '../test/views'

const TABLE = '| Task | Owner |\n| ---- | ----- |\n| Draft | Ana |'
const BLOCKS: Record<string, { text: string; drawn: string }> = {
  table: { text: TABLE, drawn: '.orden-table-wrap' },
  diagram: { text: '```mermaid\ngraph LR\nA-->B\n```', drawn: '.orden-diagram' },
  maths: { text: '$$\nx^2 + y^2 = z^2\n$$', drawn: '.orden-math-block' },
  embed: { text: '![[Agenda]]', drawn: '.orden-embed' },
  contents: { text: '[toc]', drawn: '.orden-toc' },
}
const marked = (lead: string, text: string) => text.replace(/^/gm, `${lead} `)
const BOXES: Record<string, (text: string) => string> = {
  quote: (text) => marked('>', `Words before.\n\n${text}\n\nWords after.`),
  callout: (text) => `> [!note] Box\n${marked('>', `Words before.\n\n${text}\n\nWords after.`)}`,
  'nested callout': (text) =>
    `> [!warning] Outer\n> Outer words.\n>\n> > [!tip] Inner\n${marked('> >', `Words before.\n\n${text}\n\nWords after.`)}`,
}
const open = keptViews()
function editor(doc: string): EditorView {
  const full = `# Box\n\n${doc}\n\nafter`
  const view = createEditor({ parent: document.body, doc: full, selection: { anchor: full.length } })
  open.push(view)
  forceParsing(view, full.length, 10_000)
  ensureSyntaxTree(view.state, full.length, 10_000)
  view.dispatch({})
  return view
}
const lineOf = (one: Element) => one.closest('.cm-line')
const text = (view: EditorView) => view.state.doc.toString()
describe('a block inside a box', () => {
  for (const [box, wrap] of Object.entries(BOXES)) {
    for (const [kind, { text: written, drawn }] of Object.entries(BLOCKS)) {
      test(`a ${kind} in a ${box} is drawn inside the box, not left as source`, () => {
        const view = editor(wrap(written))
        const found = [...view.contentDOM.querySelectorAll(drawn)]
        expect(found).toHaveLength(1)
        const line = found[0] && lineOf(found[0])
        expect(line?.classList.contains('orden-quote')).toBe(true)
        expect(view.contentDOM.querySelectorAll('.cm-line.orden-table')).toHaveLength(0)
      })
    }
    test(`a code block in a ${box} is dressed as code inside the box`, () => {
      const view = editor(wrap('```js\nlet total = 1\n```'))
      expect(view.contentDOM.querySelectorAll('.cm-line.orden-code.orden-quote')).toHaveLength(3)
    })
  }
  test('a callout that ends in a table closes its box on the line that holds the table', () => {
    const view = editor(`> [!tip] Ends in a table\n${marked('>', TABLE)}`)
    const table = view.contentDOM.querySelector('.orden-table-wrap')
    expect(table && lineOf(table)?.classList.contains('orden-box-foot')).toBe(true)
  })
  test('an inner callout that ends both boxes in a table closes the outer one too', () => {
    const view = editor(`> [!warning] Outer\n> > [!tip] Inner\n${marked('> >', TABLE)}`)
    const table = view.contentDOM.querySelector('.orden-table-wrap')
    const line = table && lineOf(table)
    expect(line?.classList.contains('orden-box-foot')).toBe(true)
    expect(line?.classList.contains('orden-box-close')).toBe(true)
  })
})
describe('a table inside a box, edited in its cells', () => {
  for (const lead of ['>', '> >']) {
    test(`typing in a cell keeps the "${lead}" marks of every row`, () => {
      const doc = marked(lead, TABLE)
      const view = editor(doc)
      const cell = [...view.dom.querySelectorAll<HTMLElement>('td')].find((one) => one.textContent === 'Ana')
      if (!cell) throw new Error('the quoted table drew no cell')
      cell.tabIndex = 0
      cell.focus()
      cell.textContent = 'Ana Lee'
      cell.dispatchEvent(new InputEvent('input', { bubbles: true }))
      const rows = text(view)
        .split('\n')
        .filter((line) => line.includes('|'))
      expect(rows).toHaveLength(3)
      for (const row of rows) expect(row.startsWith(`${lead} |`)).toBe(true)
      expect(rows[2]).toContain('Ana Lee')
    })
  }
})
describe('words typed beside a table inside a box', () => {
  test('stay in the box and leave the table whole', () => {
    const doc = `> [!note] Box\n> words\n${marked('>', TABLE)}`
    const view = editor(doc)
    const at = text(view).indexOf('words') + 'words'.length
    view.dispatch({ selection: { anchor: at }, userEvent: 'select' })
    view.dispatch({ changes: { from: at, insert: 's' }, selection: { anchor: at + 1 }, userEvent: 'input.type' })
    expect(text(view)).toBe(`# Box\n\n${doc.replace('words', 'wordss')}\n\nafter`)
  })
})
