// @vitest-environment jsdom
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import '@orden/markdown/eager'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { noRects } from '../test/views'
import { turnBlocksInto } from './block/commands'
import type { BlockShape } from './block/shape'
import { blockAt } from './block/span'
import { verbatimBlockAt } from './code'
import { insertChart, insertPageBreak } from './commands'
import { createEditor } from './editor'
import { ordenBindings, standardBindings } from './keymap'
import { loadLineCommands } from './line-door'
import { ordenMarkdownExtensions } from './markdown/extensions'
import { enclosing } from './nodes'
import { documentOf, SharedDoc, undoEdit } from './shared'

const open: EditorView[] = []
beforeAll(async () => {
  noRects()
  await loadLineCommands()
})
afterEach(() => {
  for (const view of open.splice(0)) view.destroy()
})
type Step = (view: EditorView) => unknown
const bound = [...ordenBindings, ...standardBindings]
const command =
  (id: string): Step =>
  (view) =>
    bound.find((one) => one.id === id)?.run(view)
const turned =
  (shape: BlockShape): Step =>
  (view) =>
    turnBlocksInto(view, view.state.selection.main.head, shape)
const typed =
  (text: string): Step =>
  (view) =>
    view.dispatch({ ...view.state.replaceSelection(text), userEvent: 'input.type' })
function opened(doc: string, from: number, to = from): EditorView {
  const view = createEditor({ parent: document.body, shared: new SharedDoc(doc) })
  open.push(view)
  ensureSyntaxTree(view.state, doc.length, 10_000)
  view.dispatch({ selection: EditorSelection.range(from, to), userEvent: 'select' })
  return view
}
function after(marked: string, ...steps: Step[]): string {
  const from = marked.search(/[‸«]/)
  const to = marked.indexOf('»')
  const view = opened(marked.replace(/[‸«»]/g, ''), from, to < 0 ? from : to - 1)
  for (const step of steps) step(view)
  return view.state.doc.toString()
}

describe('A block put into an item or a quote stays in it', () => {
  test.each([
    ['1. one‸\n2. two', 'code-block', '1. one\n   ```\n   \n   ```\n2. two'],
    ['- item‸\n    - child', 'code-block', '- item\n  ```\n  \n  ```\n    - child'],
    ['- item‸\n    - child', 'math-block', '- item\n  $$\n  \n  $$\n    - child'],
    ['- item‸\n    - child', 'rule', '- item\n\n  ---\n  \n    - child'],
    ['> a‸\n> b', 'code-block', '> a\n> ```\n> \n> ```\n> b'],
    ['> a\n> ‸\n> b', 'code-block', '> a\n> ```\n> \n> ```\n> b'],
    ['- ‸', 'code-block', '- ```\n  \n  ```'],
    ['> - a\n>   «b»', 'math-block', '> - a\n>   $$\n>   b\n>   $$'],
    ['---\na: ‸b\n---\nx', 'code-block', '---\na: b\n---\n```\n\n```\nx'],
    ['---\na: b\n«---\nx» y', 'code-block', '---\na: b\n---\nx y\n```\n\n```'],
    ['```\na«b\n```\nx»', 'math-block', '```\nab\n```\nx\n$$\n\n$$'],
    ['- a\n‸\n    - b', 'code-block', '- a\n  ```\n  \n  ```\n    - b'],
    ['- a\n\t- b\n‸\n\t\t- c', 'math-block', '- a\n\t- b\n\t  $$\n\t  \n\t  $$\n\t\t- c'],
    ['- a\n«- b\n    - c»\n        - d', 'code-block', '- a\n- b\n    - c\n      ```\n      \n      ```\n        - d'],
    ['- a\n‸\n- b', 'code-block', '- a\n```\n\n```\n- b'],
    ['- a\n\n      co‸de', 'code-block', '- a\n\n      code\n  ```\n  \n  ```'],
  ])('%j with %s', (note, id, expected) => {
    expect(after(note, command(`paragraph.${id}`))).toBe(expected)
  })
  test('a table goes under the line of the quote it was asked for on', () => {
    expect(after('> a‸\n> b', command('paragraph.table'))).toMatch(/^> a\n>\n> \|.*\n> \| -.*\n> \|.*\n> \|.*\n>\n> b$/)
  })
  test('the caret is in the block, where words go into it', () => {
    expect(after('1. one‸\n2. two', command('paragraph.math-block'), typed('x'))).toBe(
      '1. one\n   $$\n   x\n   $$\n2. two',
    )
  })
})
describe('Nothing is written into a line that takes no words', () => {
  test.each([
    ['```js\ncode\n```\n‸', '```js\ncode\n```\n[^1]\n\n[^1]: '],
    ['$$\nx\n$$\n\n‸', '$$\nx\n$$\n\n[^1]\n\n[^1]: '],
    ['---\na: b\n---\n‸', '---\na: b\n---\n[^1]\n\n[^1]: '],
    ['```\ncode\n```‸\nx', '```\ncode\n```\nx'],
    ['| a |\n| - |‸\n| b |', '| a |\n| - |\n| b |'],
  ])('a footnote at %j', (note, expected) => {
    expect(after(note, command('paragraph.footnote'))).toBe(expected)
  })
  test.each(['format.bold', 'format.code', 'format.underline', 'format.comment', 'format.link', 'format.image'])(
    '%s leaves a fence, code and the divider of a table alone',
    (id) => {
      for (const note of ['```\nw1\nw2«\n```\n»', '```\nw«1»\n```', '$$\n«x»\n$$', '| a |\n| -«-» |\n| b |'])
        expect(after(note, command(id))).toBe(note.replace(/[«»]/g, ''))
    },
  )
})
test('a command at the end of a note that is not read that far yet knows the code it is in', () => {
  const doc = `${`${'words '.repeat(100)}\n\n`.repeat(60)}\`\`\`\ncode\n\`\`\``
  const state = EditorState.create({
    doc,
    extensions: markdown({ base: markdownLanguage, extensions: ordenMarkdownExtensions }),
  })
  expect(syntaxTree(state).length).toBeLessThan(doc.length)
  expect(verbatimBlockAt(state, state.doc.line(state.doc.lines - 1))?.name).toBe('FencedCode')
})
describe('Move line, copy line and join lines keep a block a block', () => {
  const TABLE = '| a | b |\n| - | - |\n| c | d |\n| e | f |'
  test.each([
    [TABLE.replace('b', 'b‸'), 'down'],
    [TABLE.replace('d', 'd‸'), 'up'],
    [TABLE.replace('f', 'f‸'), 'down'],
    [`x\n\n${TABLE.replace(/^/gm, '> ').replace('b', 'b‸')}`, 'down'],
    [`- x\n${TABLE.replace(/^/gm, '  ').replace('b', 'b‸')}`, 'up'],
    ['---\na: b\n---\n‸x', 'up'],
    ['---\na: b‸\n---\nx', 'down'],
    ['```‸\nx\n```', 'down'],
  ])('%j moved %s stays as it is', (note, way) => {
    expect(after(note, command(`edit.move-line-${way}`))).toBe(note.replace('‸', ''))
  })
  test('a row goes past a row, in a quote too', () => {
    const quoted = TABLE.replace(/^/gm, '> ')
    expect(after(quoted.replace('d', 'd‸'), command('edit.move-line-down'))).toBe(
      '> | a | b |\n> | - | - |\n> | e | f |\n> | c | d |',
    )
  })
  test('a line outside steps over code whole', () => {
    expect(after('- a\n  ```\n  c\n  ```\n‸x', command('edit.move-line-up'))).toBe('- a\nx\n\n  ```\n  c\n  ```')
  })
  test.each([
    ['«<div>\nx\n</div>»\n\na\nb', 'down', 'a\n\n<div>\nx\n</div>\n\nb'],
    ['a\n\n«| x |\n| - |»\n\nb', 'down', 'a\n\nb\n\n| x |\n| - |'],
    ['- a\n  «<div>\n  </div>»\n\nb', 'up', '  <div>\n  </div>\n\n- a\n\nb'],
    ['x\n«```\n        a\n```»', 'up', '```\n        a\n```\nx'],
    ['> w\n> x‸\n>\n> | a |\n> | - |', 'down', '> w\n>\n> | a |\n> | - |\n>\n> x'],
    ['> | a |\n> | - |\n>\n> x‸', 'up', '> x\n>\n> | a |\n> | - |'],
  ])('%j moved %s takes no line beside it in', (note, way, expected) => {
    expect(after(note, command(`edit.move-line-${way}`))).toBe(expected)
  })
  test('a fence is not copied by itself, nor joined to a line', () => {
    for (const id of ['copy-line-up', 'copy-line-down', 'join-lines'])
      expect(after('```\nx\n```‸\ny', command(`edit.${id}`))).toBe('```\nx\n```\ny')
    expect(after('x‸\n| a |\n| - |', command('edit.join-lines'))).toBe('x\n| a |\n| - |')
  })
})
test('outdenting a line of code in an item does not take it out of the item', () => {
  expect(after('- a\n  ```\n  x‸\n  ```', command('edit.outdent'))).toBe('- a\n  ```\n  x\n  ```')
})
describe('Insert line above', () => {
  test.each([
    ['> one\n> two‸', '> one\n> new\n> two'],
    ['> [!NOTE] t\n> one\n> two‸', '> [!NOTE] t\n> one\n> new\n> two'],
    ['> one‸', 'new\n> one'],
    ['- a\n  - b‸', '- a\n  new\n  - b'],
    ['- a\n  > b\n  > c‸', '- a\n  > b\n  > new\n  > c'],
    ['| a | b |\n| - | - |\n| c | d‸ |', '| a | b |\n| - | - |\n| new  |   |\n| c | d |'],
    ['> | a |\n> | - |‸', '> | a |\n> | - |\n> | new  |'],
  ])('%j', (note, expected) => {
    expect(after(note, command('edit.insert-line-above'), typed('new'))).toBe(expected)
  })
  test('leaves the properties the first of the note', () => {
    expect(after('---‸\na: b\n---', command('edit.insert-line-above'))).toBe('---\na: b\n---')
  })
})
describe('The items beside a changed item', () => {
  test.each([
    ['quoted', '- a‸\n    - b\n        - c', command('paragraph.quote'), '> - a\n- b\n    - c'],
    ['a heading', '- a‸\n    - b\n\n      more', command('paragraph.heading-2'), '## a\n- b\n\n  more'],
    ['plain words', '- a‸\n\t- b', command('paragraph.bullet-list'), 'a\n- b'],
    ['gone', '- a‸\n    - b', command('edit.delete-line'), '- b'],
    [
      'gone from the middle',
      '- a\n    - b‸\n        - c\n    - d',
      command('edit.delete-line'),
      '- a\n    - c\n    - d',
    ],
    [
      'gone with one of its own',
      '- a\n    «- b\n        - c»\n            - d\n        - e\n- f',
      command('edit.delete-line'),
      '- a\n    - d\n    - e\n- f',
    ],
    ['taken out of the quote', '> - a‸\n>     - b\n>         - c', command('paragraph.quote'), '- a\n> - b\n>     - c'],
    [
      'a heading in the middle',
      '- a\n\t- b‸\n\t\t- c\n\t- d',
      command('paragraph.heading-2'),
      '- a\n\t## b\n\t- c\n\t- d',
    ],
    ['gone, with code under it', '- a‸\n\n      code\n\n    - b', command('edit.delete-line'), '\n    code\n\n  - b'],
    [
      'put in another order, with code under it',
      '«\n- a»\n\n      code',
      command('edit.reverse-lines'),
      '- a\n\n\n      code',
    ],
    [
      'one below, past a wider number',
      '9. a\n   - x‸\n10. b\n    - y',
      command('edit.move-line-down'),
      '9. a\n10. b\n    - x\n    - y',
    ],
    ['one above its parent', '- a\n    - b‸', command('edit.move-line-up'), '- b\n- a'],
    ['turned with the selection inside a nested one', '- a\n  - «b»\n- c', turned('numbered'), '- a\n  1. b\n- c'],
    ['turned behind a tab', '- a\n\t- b‸\n\t- c', turned('numbered'), '- a\n\t1. b\n\t- c'],
    [
      'moved with one of its own above their parent',
      '- a\n  - «b\n    - c»\n      - d',
      command('edit.move-line-up'),
      '  - b\n    - c\n- a\n    - d',
    ],
    [
      'taken out of the quote with one of its own',
      '> «- a\n>     - b»\n>         - c\n>             - d',
      command('paragraph.quote'),
      '- a\n    - b\n> - c\n>     - d',
    ],
    [
      'left above by code of its own, in a quote',
      '> - a\n>\n>       co‸de',
      command('edit.move-block-up'),
      '>     code\n> - a',
    ],
    [
      'moved above its parent in a quote',
      '> - a\n>     - b‸\n>         - c',
      command('edit.move-block-up'),
      '> - b\n> - a\n>     - c',
    ],
  ])('when it is %s', (_name, note, step, expected) => {
    expect(after(note, step)).toBe(expected)
  })
  test.each([
    ['bullet', '- a\n  - b\n    - c\n- d'],
    ['numbered', '1. a\n   1. b\n      1. c\n2. d'],
    ['task', '- [ ] a\n  - [ ] b\n    - [ ] c\n- [ ] d'],
    ['heading2', '## a\nb\nc\nd'],
    ['paragraph', 'a\nb\nc\nd'],
    ['quote', '> - a\n>   - b\n>     - c\n> - d'],
  ] as const)('a quote with a nested list in it, turned into %s', (shape, expected) => {
    expect(after('> - a‸\n>   - b\n>     - c\n> - d', turned(shape))).toBe(expected)
  })
  test.each([
    ['heading-2', '- a\n  - b\n    ## \n    - c'],
    ['bullet-list', '- a\n  - b\n    - \n    - c'],
    ['ordered-list', '- a\n  - b\n    1. \n    - c'],
    ['task-list', '- a\n  - b\n    - [ ] \n    - c'],
    ['task', '- a\n  - b\n    - [ ] \n    - c'],
    ['body', '- a\n  - b\n\n    - c'],
  ])('a %s on an empty line in an item stays in it', (id, expected) => {
    expect(after('- a\n  - b\n‸\n    - c', command(`paragraph.${id}`))).toBe(expected)
  })
  test('a heading on the empty line that ends HTML in an item is not taken into it', () => {
    expect(after('- a\n  <div>\n  </div>\n‸\n  - b', command('paragraph.heading-2'))).toBe(
      '- a\n  <div>\n  </div>\n\n  ## \n  - b',
    )
  })
  test('a selection from an empty line in an item is wrapped in the item', () => {
    expect(after('- a\n«\n  more»\n  - b', command('paragraph.code-block'))).toBe(
      '- a\n  ```\n  \n  more\n  ```\n  - b',
    )
  })
  test.each([
    ['1. a‸\n   ```\n   \tx\n   ```', turned('bullet'), '- a\n  ```\n  \tx\n  ```'],
    ['1. a‸\n   ```\n   \tx\n   ```', turned('paragraph'), 'a\n```\n\tx\n```'],
    ['- a‸\n\t```\n\t\tx\n\t```', turned('numbered'), '1. a\n\t ```\n\t \tx\n\t ```'],
    ['- a\n  - b‸\n    ```\n    \t\tx\n    ```', command('edit.outdent'), '- a\n- b\n  ```\n  \t\tx\n  ```'],
    [
      '- a\n  - b‸\n    ```\n    \t\tx\n    ```',
      command('edit.indent'),
      '- a\n    - b\n      ```\n      \t\tx\n      ```',
    ],
  ])('the tabs of code in it are the code’s own: %j', (note, step, expected) => {
    expect(after(note, step)).toBe(expected)
  })
  test('quoting a line of code quotes the code', () => {
    expect(after('```\nx‸\n```\ny', command('paragraph.quote'))).toBe('> ```\n> x\n> ```\ny')
  })
})

const LEAVES = new Set(['FencedCode', 'CodeBlock', 'Table', 'BlockMath', 'FrontMatter', 'HTMLBlock', 'ATXHeading2'])
const BLOCKS: Record<string, string[]> = {
  words: ['w'],
  heading: ['## w'],
  code: ['```', 'w', '      w', '```'],
  maths: ['$$', 'w', '$$'],
  table: ['| w | w |', '| - | - |', '| w | w |', '| w | w |'],
  html: ['<div>', 'w', '</div>'],
  indented: ['', '    w', ''],
}
const HOLDERS: Record<string, (inner: string[]) => string[]> = {
  note: (inner) => inner,
  bullet: (inner) => ['- w', ...inner.map((line) => `  ${line}`), '- w'],
  'wide bullet': (inner) => ['- w', '    - w', ...inner.map((line) => `      ${line}`), '- w'],
  number: (inner) => ['9. w', ...inner.map((line) => `   ${line}`), '10. w', '    - w'],
  quote: (inner) => ['> w', '>', ...inner.map((line) => `> ${line}`), '>', '> w'],
  callout: (inner) => ['> [!NOTE] w', ...inner.map((line) => `> ${line}`)],
  'quote in an item': (inner) => ['- w', ...inner.map((line) => `  > ${line}`), '- w'],
  'item in a quote': (inner) => ['> - w', ...inner.map((line) => `>   ${line}`), '> - w'],
}
const numberedWords = (note: string) => {
  let count = 1
  return note.replace(/\bw\b/g, () => `w${count++}`)
}
const DEEP = '- w\n    - w\n        - w\n            - w\n        - w\n    - w\n- w'
const DEEP_NOTES = new Set(
  [DEEP, DEEP.replaceAll('    ', '\t'), DEEP.replaceAll('-', '1.'), DEEP.replace(/^/gm, '> ')].map(numberedWords),
)
function notes(): string[] {
  const found: string[] = []
  for (const [name, holder] of Object.entries(HOLDERS))
    for (const front of name === 'note' ? [[], ['---', 'w: w', '---']] : [[]])
      for (const [kind, block] of Object.entries(BLOCKS)) {
        if (kind === 'html' && /quote|callout/.test(name)) continue
        const lines = [...front, 'w', '', ...holder([...block, '']), '', 'w', '', '- w', '    - w', '', 'w']
        found.push(numberedWords(lines.join('\n').replace(/[ >]+$/gm, (tail) => tail.trimEnd())))
      }
  return found
}
interface Read {
  leaf: string
  item: boolean
}
function read(view: EditorView): Map<string, Read> {
  const { doc } = view.state
  const tree = ensureSyntaxTree(view.state, doc.length, 10_000)
  const found = new Map<string, Read>()
  for (const { 0: word, index } of doc.toString().matchAll(/w\d+/g)) {
    const inner = tree?.resolveInner(index, 1)
    const around = inner ? [...enclosing(inner)] : []
    const leaf = around.find((node) => LEAVES.has(node.name))?.name ?? 'words'
    const item = around.find((node) => node.name === 'ListItem')
    found.set(word, { leaf, item: !!item && item.from >= doc.lineAt(index).from })
  }
  return found
}
const INSERTS = ['table', 'code-block', 'math-block', 'rule', 'callout', 'toc'].map((id) => `paragraph.${id}`)
const EDITS: Record<string, Step> = {
  ...Object.fromEntries(
    [
      ...INSERTS,
      'paragraph.footnote',
      'paragraph.quote',
      'paragraph.heading-2',
      'paragraph.heading-up',
      'paragraph.body',
      'paragraph.task',
      'paragraph.task-list',
      'paragraph.bullet-list',
      'paragraph.ordered-list',
      'format.bold',
      'format.underline',
      'format.link',
      'format.highlight',
      'edit.indent',
      'edit.outdent',
      'edit.join-lines',
      'edit.sort-lines',
      'edit.reverse-lines',
      'edit.move-line-up',
      'edit.move-line-down',
      'edit.copy-line-up',
      'edit.copy-line-down',
      'edit.duplicate-block',
      'edit.move-block-up',
      'edit.move-block-down',
      'edit.insert-line-above',
    ].map((id) => [id, command(id)]),
  ),
  ...Object.fromEntries(
    (['heading2', 'paragraph', 'bullet', 'numbered', 'task', 'quote'] as const).map((shape) => [
      `turn into ${shape}`,
      turned(shape),
    ]),
  ),
  chart: insertChart,
  'page break': insertPageBreak,
}
const AT_ANY_LINE = Object.keys(EDITS)
const ALL = [...notes(), ...DEEP_NOTES]
const LINES_BETWEEN = 29
const WRITES_IN: Record<string, string> = {
  'paragraph.code-block': 'FencedCode',
  'paragraph.math-block': 'BlockMath',
  'paragraph.callout': 'words',
}
const JOINS = 'edit.join-lines'
const KEEPS_THE_CARET = /move-line|copy-line|indent|outdent/
const ahead = ({ state }: EditorView) => {
  const { head } = state.selection.main
  return state.doc.sliceString(head, state.doc.lineAt(head).to).replace(/^\d+(?=[.)])/, '')
}

describe('Any command on any line of any block', () => {
  test.each(AT_ANY_LINE)('%s: the blocks it was not asked to change stay as they were, and one undo', (name) => {
    const broken: string[] = []
    const view = opened('', 0)
    for (const [nth, note] of ALL.entries()) {
      const lines = note.split('\n')
      let start = 0
      lines.forEach((line, at) => {
        const caret = start + ((at + nth) % 3 ? line.length : (/^[ >]*/.exec(line)?.[0].length ?? 0))
        start += line.length + 1
        if (!DEEP_NOTES.has(note) && (at + nth + AT_ANY_LINE.indexOf(name)) % LINES_BETWEEN) return
        documentOf(view)?.replace(note)
        view.dispatch({ selection: EditorSelection.cursor(caret), userEvent: 'select' })
        const before = read(view)
        const span = /turn|block-|duplicate/.test(name) ? blockAt(view.state, caret) : null
        const block = span && span.kind !== 'list' ? note.slice(span.from, span.to) : ''
        const parent = span ? view.state.doc.lineAt(span.from).text : name === JOINS ? (lines[at + 1] ?? '') : ''
        const own = new Set(`${line} ${parent} ${block}`.match(/w\d+/g) ?? [])
        const rest = ahead(view)
        EDITS[name]?.(view)
        const said = view.state.doc.toString()
        const written = WRITES_IN[name]
        const lands = !KEEPS_THE_CARET.test(name) || ahead(view) === rest
        if (written && said !== note) typed('w0')(view)
        const now = read(view)
        const caretIsRight = lands && (!written || said === note || now.get('w0')?.leaf === written)
        const lost = [...before].filter(([word, was]) => {
          const is = now.get(word)
          if (!is || own.has(word)) return !is
          return (is.leaf !== was.leaf && was.leaf !== 'CodeBlock') || (was.item && !is.item)
        })
        if (written && said !== note) undoEdit(view)
        if (said !== note && view.state.doc.toString() !== note) undoEdit(view)
        const back = view.state.doc.toString() === note
        const wrong = [...lost.map(([word]) => word), ...(back ? [] : ['undo']), ...(caretIsRight ? [] : ['caret'])]
        if (wrong.length) broken.push(`${wrong.join(' ')}, line ${at + 1}\n${note}\n=>\n${said}`)
      })
    }
    expect(broken.length, broken.slice(0, 3).join('\n\n=====\n\n')).toBe(0)
  })
  test.each(AT_ANY_LINE.filter((name) => !/^(edit.(join|sort|reverse|.*block)|turn)/.test(name)))(
    '%s with a whole block selected: the others stay as they were, and a moved one too',
    (name) => {
      const broken: string[] = []
      for (const note of ALL.filter((_, nth) => (nth + AT_ANY_LINE.indexOf(name)) % 4 === 0)) {
        const view = opened(note, 0)
        const spans: [number, number][] = []
        syntaxTree(view.state).iterate({
          enter: ({ name: kind, from, to }) => {
            if (!LEAVES.has(kind) || kind === 'FrontMatter') return
            spans.push([view.state.doc.lineAt(from).from, view.state.doc.lineAt(to).to])
          },
        })
        for (const [from, to] of spans) {
          view.dispatch({ selection: EditorSelection.range(from, to), userEvent: 'select' })
          const before = read(view)
          const stays = /move|copy|edit.indent/.test(name) && before.get(/w\d+/.exec(note.slice(from, to))?.[0] ?? '')
          const own = new Set(stays && stays.leaf !== 'CodeBlock' ? [] : note.slice(from, to).match(/w\d+/g))
          EDITS[name]?.(view)
          const said = view.state.doc.toString()
          const now = read(view)
          const lost = [...before].filter(([word, was]) => {
            const is = now.get(word)
            return !is || (!own.has(word) && (is.leaf !== was.leaf || (was.item && !is.item)))
          })
          if (said !== note) undoEdit(view)
          if (view.state.doc.toString() !== note) lost.push(['undo', { leaf: '', item: false }])
          if (lost.length) broken.push(`${lost.map(([word]) => word).join(' ')}, from ${from}\n${note}\n=>\n${said}`)
        }
        open.pop()?.destroy()
      }
      expect(broken.length, broken.slice(0, 3).join('\n\n=====\n\n')).toBe(0)
    },
  )
})
