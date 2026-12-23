// @vitest-environment jsdom
import type { EditorState, TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { renderMarkdown } from '@orden/markdown'
import { htmlToMarkdown } from '@orden/markdown/from-html'
import { loadFor } from '@orden/markdown/engines'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { noteState, noteView, shown } from '../test/notes'
import { copiedFlavours } from './copy'
import { loadLineCommands } from './line-door'
import { delimitedToTable, pastedMarkdown, pasteHere, pastePlain } from './paste'
import { linkedPaste } from './paste-link'
import { placed, plainly } from './paste-place'

beforeAll(async () => {
  await loadLineCommands()
  await vi.waitFor(() => expect(copiedFlavours(noteState('«a»'))?.html).toBeTruthy())
})
afterEach(() => vi.unstubAllGlobals())
type Route = (state: EditorState, text: string) => TransactionSpec | null
function landed(marked: string, text: string, route: Route = placed): string | null {
  const state = noteState(marked)
  const spec = route(state, text)
  return spec && shown(state.update(spec).state)
}
interface Copied {
  text: string
  html: string
}
function copied(marked: string): Copied {
  const flavours = copiedFlavours(noteState(marked))
  return { text: flavours?.text ?? '', html: flavours?.html ?? '' }
}
function clipboard({ text, html }: Copied) {
  const flavours: Record<string, string> = { 'text/plain': text, 'text/html': html }
  const item = {
    types: Object.keys(flavours).filter((type) => flavours[type]),
    getType: (type: string) => Promise.resolve(new Blob([flavours[type] ?? ''])),
  }
  vi.stubGlobal('navigator', {
    clipboard: { read: () => Promise.resolve([item]), readText: () => Promise.resolve(text) },
  })
}
const keys = (view: EditorView, { text, html }: Copied) => {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  const getData = (type: string) => ({ 'text/plain': text, 'text/html': html })[type] ?? ''
  Object.defineProperty(event, 'clipboardData', { value: { files: [], getData } })
  view.contentDOM.dispatchEvent(event)
}
const menu = (view: EditorView, from: Copied) => {
  clipboard(from)
  pasteHere(view)
}
const plain = (view: EditorView, from: Copied) => {
  clipboard(from)
  pastePlain(view)
}
async function pasted(marked: string, from: Copied, by = keys): Promise<string> {
  const view = noteView(marked)
  const before = view.state
  by(view, from)
  await vi.waitFor(() => expect(view.state).not.toBe(before))
  return shown(view.state)
}

const TABLE = '| a | b |\n| --- | --- |\n| c | d |'
const OTHER = '| x | y |\n| - | - |'
describe('where words copied in Orden land', () => {
  test.each([
    ['abc ‸def', '**x** y', 'abc **x** y‸def'],
    ['‸def', '**x** y', '**x** y‸def'],
    ['abc ‸', TABLE, `abc\n\n${TABLE}‸`],
    ['abc ‸def', TABLE, `abc\n\n${TABLE}‸\n\ndef`],
    ['abc‸\nnext', TABLE, `abc\n\n${TABLE}‸\n\nnext`],
    ['above\n‸', TABLE, `above\n\n${TABLE}‸`],
    ['‸', '## Head', '## Head‸'],
    ['abc def‸', '## Head', 'abc def\n\n## Head‸'],
    ['abc ‸def', 'x\n\n## Head', 'abc x\n\n## Head‸\n\ndef'],
    ['- abc‸', TABLE, `- abc\n\n  ${TABLE.replaceAll('\n', '\n  ')}‸`],
    ['> abc‸', '## H\n\nx', '> abc\n>\n> ## H\n>\n> x‸'],
    ['- see‸', '```diff\n- old\n```', '- see\n\n  ```diff\n  - old\n  ```‸'],
    ['> see‸', '```\n> prompt\n```', '> see\n>\n> ```\n> > prompt\n> ```‸'],
    ['1. see‸', '1. a\n2. b', '1. see\n\n   1. a\n   2. b‸'],
    ['> - see‸', '- a\n- b', '> - see\n>\n>   - a\n>   - b‸'],
    ['- [ ] task ‸', 'one\n\ntwo', '- [ ] task one\n\n  two‸'],
    ['1. [ ] task ‸', 'one\n\ntwo', '1. [ ] task one\n\n   two‸'],
    ['- > quote‸', 'one\n\ntwo', '- > quoteone\n  >\n  > two‸'],
    ['> - > deep‸', 'one\n\ntwo', '> - > deepone\n>   >\n>   > two‸'],
    ['-‸5', 'one\ntwo', '-one\ntwo‸5'],
    ['- *‸it*', 'one\ntwo', '- *one\n  two‸it*'],
    ['3.‸', 'one\ntwo', '3.one\ntwo‸'],
  ])('%j takes %j', (marked, text, wanted) => {
    expect(landed(marked, text)).toBe(wanted)
  })
  test.each([
    ['- ‸', '- x\n- y', '- x\n- y‸'],
    ['- a\n- ‸', '- x\n- y', '- a\n- x\n- y‸'],
    ['  - ‸', '- x\n  - y', '  - x\n    - y‸'],
    ['> - ‸', '- x\n- y', '> - x\n> - y‸'],
    ['- [ ] ‸', '- x', '- x‸'],
    ['- ‸', TABLE, `- ${TABLE.replaceAll('\n', '\n  ')}‸`],
    ['- ‸', 'one\n\ntwo', '- one\n\n  two‸'],
    ['- a\n- ‸', 'b\n- c', '- a\n- b\n- c‸'],
    ['1. a\n2. ‸', 'b\n3. c', '1. a\n2. b\n3. c‸'],
    ['- [ ] a\n- [ ] ‸', 'b\n- [ ] c', '- [ ] a\n- [ ] b\n- [ ] c‸'],
    ['> a\n> ‸', 'b\n> c', '> a\n> b\n> c‸'],
    ['- a\n  - b\n  - ‸', 'b\n  - c', '- a\n  - b\n  - b\n  - c‸'],
    ['- a\n- ‸', 'b\n  - c\n- d', '- a\n- b\n  - c\n- d‸'],
    ['1. a\n2. ‸', 'b\n   1. c\n3. d', '1. a\n2. b\n   1. c\n3. d‸'],
  ])('the empty item %j takes %j', (marked, text, wanted) => {
    expect(landed(marked, text)).toBe(wanted)
  })
  test.each([
    ['One.\n\n‸Two.', '- a\n- b\n'],
    ['One.\n\n‸Two.', '- a\n- b\n  and c\n'],
    ['One.\n\n‸Two.', '- a\n- b\n\n  More.\n'],
    ['One.\n\n‸Two.', '> a\n> b\n'],
    ['One.\n\n‸Two.', `${TABLE}\n`],
    ['One.\n‸\nTwo.', '- a\n- b'],
    ['One.\n‸\nTwo.', '> a\n> b'],
    ['One.‸\nTwo.', '- a\n- b'],
    ['One.\n- ‸\nTwo.', '- a\n- b'],
  ])('%j keeps the words under %j a paragraph', (marked, text) => {
    for (const route of [placed, plainly]) {
      if (route === plainly && !marked.includes('- ')) continue
      expect(renderMarkdown(landed(marked, text, route)!.replace('‸', ''))).toMatch(/<p>Two\.<\/p>\n$/)
    }
  })
  test.each([
    [`${OTHER}\n‸\nMore.`, TABLE, 2, 0],
    [`Intro.\n‸\n${OTHER}`, TABLE, 2, 0],
    [`Intro.\n‸\n${OTHER}`, '| e | f |', 1, 1],
    [`${OTHER}\n‸| p | q |`, '| e | f |\n', 1, 0],
    [`${OTHER}\n«| p | q |\n»| r | s |`, '| e | f |\n', 1, 0],
  ])('%j and %j make %i tables', (marked, text, tables, words) => {
    const drawn = renderMarkdown(landed(marked, text)!.replace('‸', ''))
    expect(drawn.split('<table')).toHaveLength(tables + 1)
    expect(drawn.split('| e | f |')).toHaveLength(words + 1)
  })
  test.each([
    ['- one\n«- two\n»- three', '- x\n- y', '- one\n- x\n- y‸\n- three'],
    ['«Old words.\n»Next line.', '**New** words.', '**New** words.‸\nNext line.'],
    ['- one\n«- two\n»- three', '> q', '- one\n> q‸\n- three'],
    ['- one\n«- two\n»- three', '- one\n', '- one\n- one\n‸- three'],
    ['First.\n«Second.\n»Third.', 'First.\n', 'First.\nFirst.\n‸Third.'],
  ])('a line picked whole, as in %j, is replaced by %j alone', (marked, text, wanted) => {
    expect(landed(marked, text)).toBe(wanted)
  })
  test('are placed at every caret', () => {
    expect(landed('abc ‸\n- ‸', '## H')).toBe('abc\n\n## H‸\n- ## H‸')
    expect(landed('- ‸\n\n- ‸', '- x\n- y', plainly)).toBe('- x\n- y‸\n\n- x\n- y‸')
    expect(landed('a‸\nb‸', 'z', plainly)).toBe('az‸\nbz‸')
  })
  test('plain text is itself, but for a list on an empty item and Windows line ends', () => {
    expect(landed('abc ‸', '## Head', plainly)).toBe('abc ## Head‸')
    expect(landed('- ‸', 'x\ny', plainly)).toBe('- x\ny‸')
    expect(landed('- ‸\n\nafter', '- milk\r\n- eggs', plainly)).toBe('- milk\n- eggs‸\n\nafter')
  })
})
describe('a whole line copied in Orden and pasted into another', () => {
  test.each([
    ['- milk\n«- bread\n»\nend', '- ‸milk\n- bread', '- bread\n- ‸milk\n- bread'],
    ['«- [ ] eggs\n»\nend', '- [ ] ‸milk\n- [ ] eggs', '- [ ] eggs\n- [ ] ‸milk\n- [ ] eggs'],
    ['1. milk\n«2. eggs\n»\nend', '1. ‸milk\n2. eggs', '1. eggs\n2. ‸milk\n3. eggs'],
    ['> - milk\n«> - bread\n»\nend', '> - «milk»\n> - eggs', '> - bread‸\n> - eggs'],
    ['«> > - bread\n»\nend', '> - «milk»\n> - eggs', '> - bread‸\n> - eggs'],
    ['«> - bread\n»\nend', '> > - «milk»\n> > - eggs', '> > - bread‸\n> > - eggs'],
    ['> [!note] S\n«> - bread\n»\nend', '> [!note] S\n> - «milk»', '> [!note] S\n> - bread‸'],
    ['- milk\n«- bread\n»\nend', '- «milk»\n- eggs', '- bread‸\n- eggs'],
    ['- milk\n«- bread\n»\nend', '- «milk\n- eggs»\n- rye', '- bread‸\n- rye'],
    ['> a\n«> b\n»\nend', '> [!note] S\n> ‸a', '> [!note] S\n> b\n> ‸a'],
    ['> a\n«> ## b\n»\nend', '> [!note] S\n> ‸a', '> [!note] S\n> ## b\n> ‸a'],
  ])('%j into %j', async (from, into, wanted) => {
    expect(await pasted(into, copied(from))).toBe(wanted)
  })
  test('a callout does not make a callout of the quote it is pasted into', async () => {
    const callout = copied('«> [!tip] Packing\n> Bring a coat.\n»\nend')
    for (const into of ['> ‸Call the bank.', '> [!note] Plans\n> ‸Call the bank.']) {
      const drawn = renderMarkdown((await pasted(into, callout)).replace('‸', ''))
      expect(drawn).toMatch(/Bring a coat\.[^]*<\/(?:div|blockquote|aside|details)>[^]*Call the bank/)
      expect(drawn).not.toContain('[!tip]')
    }
  })
})
describe('by the keys and by the menu', () => {
  const code = { text: 'let a = 1\nlet b = 2', html: '<pre><code>let a = 1\nlet b = 2</code></pre>' }
  const sheet = { text: 'a,b\tc,d\n1,2\t3,4', html: '' }
  const tex = { text: String.raw`\sum_{i} x_i^2 \left[ a \right]`, html: String.raw`<span>\sum_{i} x_i^2</span>` }
  const list = { text: '- x\r\n- y', html: '' }
  const bold = { text: ' well', html: '<span> </span><b>well</b>' }
  const link = { text: 'the docs', html: '<a href="https://docs.dev">the docs</a>' }
  const paragraphs = { text: 'one\n\ntwo', html: '<div data-orden="markdown"><p>one</p><p>two</p></div>' }
  test.each<[string, Copied, string]>([
    ['```js\n‸\n```', code, '```js\nlet a = 1\nlet b = 2‸\n```'],
    ['- a\n  ```js\n  ‸\n  ```\n\nb', code, '- a\n  ```js\n  let a = 1\n  let b = 2‸\n  ```\n\nb'],
    ['> ```js\n> ‸\n> ```\n\nb', code, '> ```js\n> let a = 1\n> let b = 2‸\n> ```\n\nb'],
    ['```\n‸\n```', sheet, '```\na,b\tc,d\n1,2\t3,4‸\n```'],
    ['‸', sheet, '| a,b | c,d |\n| --- | --- |\n| 1,2 | 3,4 |‸'],
    ['$$\n‸\n$$', tex, `$$\n${tex.text}‸\n$$`],
    ['Sum: $‸$', tex, `Sum: $${tex.text}‸$`],
    ['Groceries\n\n- ‸', list, 'Groceries\n\n- x\n- y‸'],
    ['Use `x`‸', bold, 'Use `x`**well**‸'],
    ['‸`npm i` installs it', link, '[the docs](https://docs.dev)‸`npm i` installs it'],
    ['> quote ‸', paragraphs, '> quote one\n>\n> two‸'],
    ['- run `x` ‸', paragraphs, '- run `x` one\n\n  two‸'],
    ['- one\n«- two\n»- three', { text: '- new', html: '' }, '- one\n- new‸\n- three'],
  ])('%j takes %j', async (marked, from, wanted) => {
    expect(await pasted(marked, from, keys)).toBe(wanted)
    expect(await pasted(marked, from, menu)).toBe(wanted)
  })
  test.each<[string, Copied, string]>([
    ['- a\n  ```js\n  ‸\n  ```\n- b', code, '- a\n  ```js\n  let a = 1\n  let b = 2‸\n  ```\n- b'],
    ['«Old words.\n»Next line.', { text: 'New.', html: '<b>New.</b>' }, 'New.‸\nNext line.'],
    ['Notes: ‸', { text: 'one\r\ntwo', html: '' }, 'Notes: one\ntwo‸'],
  ])('as plain text, %j takes %j', async (marked, from, wanted) => {
    expect(await pasted(marked, from, plain)).toBe(wanted)
  })
  test('where the clipboard shows only its text, the menu pastes that', async () => {
    const view = noteView('start ‸ end')
    vi.stubGlobal('navigator', {
      clipboard: { read: () => Promise.reject(new Error('refused')), readText: () => Promise.resolve('one\r\ntwo') },
    })
    pasteHere(view)
    await vi.waitFor(() => expect(shown(view.state)).toBe('start one\ntwo‸ end'))
  })
})
describe('what a clipboard comes to', () => {
  const vscode = (...lines: string[]) =>
    `<meta charset="utf-8"><div style="color: #ccc;font-family: Consolas, 'Courier New', monospace;white-space: pre;">${lines
      .map((line) => (line ? `<div><span style="color: #9cdcfe;">${line}</span></div>` : '<br>'))
      .join('')}</div>`
  const docs = (...spans: [string, string][]) =>
    `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-7a1b"><p dir="ltr">${spans
      .map(([words, style]) => `<span style="font-weight:400;${style};white-space:pre-wrap;">${words}</span>`)
      .join('')}</p></b>`
  const docsItem = (words: string) =>
    `<li dir="ltr" style="list-style-type:disc;white-space:pre;" aria-level="1"><p dir="ltr" role="presentation"><span style="font-weight:400;">${words}</span></p></li>`
  const word = (...items: [string, string][]) =>
    `<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><style><!--p.MsoNormal{margin:0cm;}--></style></head><body><!--StartFragment-->${items
      .map(
        ([mark, words]) =>
          `<p class=MsoListParagraph style='margin-left:36.0pt;text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>${mark}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]><span lang=EN-GB>${words}<o:p></o:p></span></p>`,
      )
      .join('\n')}<!--EndFragment--></body></html>`
  test.each<[string, string, string, string | null]>([
    ['a page', '<h2>Title</h2>', '# Something else', '## Title'],
    ['plain text', '', 'just words', null],
    ['HTML that comes to nothing', '<style>p{}</style>', '', null],
    [
      'one Excel cell',
      '<table border=0 width=64>\r\n <col width=64>\r\n <tr>\r\n<!--StartFragment-->\r\n  <td>Order 4471</td>\r\n<!--EndFragment-->\r\n </tr>\r\n</table>',
      'Order 4471\r\n',
      'Order 4471',
    ],
    [
      'one Calc cell',
      '<table cellspacing="0"><colgroup width="85"></colgroup><tr><td align="left">Order 4471</td></tr></table>',
      'Order 4471',
      'Order 4471',
    ],
    [
      'VS Code lines',
      vscode('def f(a_b):', '', '&#160; &#160; return a*b*2'),
      'def f(a_b):\n\n    return a*b*2',
      '```\ndef f(a_b):\n\n    return a*b*2\n```',
    ],
    [
      'one VS Code line',
      vscode('def __init__(self, **kw): Array&lt;str&gt;'),
      'def __init__(self, **kw): Array<str>',
      '`def __init__(self, **kw): Array<str>`',
    ],
    [
      'a Google Docs list',
      `<b style="font-weight:normal;" id="docs-internal-guid-5c1f"><ul>${docsItem('Milk')}${docsItem('Eggs')}</ul></b>`,
      'Milk\nEggs',
      '- Milk\n- Eggs',
    ],
    ['Word bullets', word(['·', 'Milk'], ['·', 'Eggs']), '·         Milk\r\n·         Eggs\r\n', '- Milk\n- Eggs'],
    ['Word numbers', word(['1.', 'Open'], ['2.', 'Pour']), '1.\tOpen\r\n2.\tPour\r\n', '1. Open\n2. Pour'],
  ])('%s', async (_what, html, text, wanted) => {
    expect(await pastedMarkdown(html, text)).toBe(wanted)
  })
  test('a clipboard Orden filled is the markdown that was copied, character for character', async () => {
    const maths = String.raw`$$B_r(x) := \left\{ y \;\middle|\; \|x - y\| < r \right\}$$`
    await loadFor(maths)
    for (const note of [maths, '> [!note] Ball\n> see [[Metrik]] and ==this==\n']) {
      const { html, text } = copied(`«${note}»`)
      expect(await pastedMarkdown(html, text)).toBe(note)
    }
  })
  test.each([
    ['', '<a href="https://a.co">https://a.co</a>', '<th>Name</th>'],
    ['<colgroup><col width="100"/></colgroup>', '<a href="https://a.co">https://a.co</a>', '<th>Name</th>'],
    ['<caption>Fruit</caption>', '<a href="https://a.co">https://a.co</a>', 'Fruit'],
    ['', '<code>__all__</code>', '<code>__all__</code>'],
  ])('a table with %j and a cell %j keeps its first row as its head', async (above, cell, wanted) => {
    for (const tag of ['td', 'th']) {
      const html = `<table${tag === 'td' ? ' data-sheets-root="1"' : ''}>${above}<tbody><tr><${tag}>Name</${tag}><${tag}>Site</${tag}></tr><tr><td>Apple</td><td>${cell}</td></tr></tbody></table>`
      const drawn = renderMarkdown((await pastedMarkdown(html, 'Name\tSite\nApple\thttps://a.co'))!)
      expect(drawn).toContain('<th>Name</th>')
      expect(drawn).toContain(wanted)
      expect(drawn).toContain(cell.replace('<a ', '<a class="url" '))
      expect(drawn).not.toContain('<td>Fruit</td>')
    }
  })
  test.each([
    [docs(['Call Bob', 'text-decoration:line-through'], [' then lunch', '']), '<del>Call Bob</del> then lunch'],
    [docs(['10', ''], ['6', 'vertical-align:super'], [' cells', '']), '10<sup>6</sup> cells'],
    [docs(['H', ''], ['2', 'vertical-align:sub'], ['O', '']), 'H<sub>2</sub>O'],
    ['<p>2<sup>n - 1</sup> ways</p>', '2<sup>n - 1</sup> ways'],
    ['<p>x<sub>i j</sub> entry</p>', 'x<sub>i j</sub> entry'],
    ['<p>Text<sup><a href="#cite-a">[note 1]</a></sup></p>', 'Text<sup><a href="#cite-a">[note 1]</a></sup>'],
    [
      '<p>Words<a href="https://a.co/n#fn1" class="footnote-ref"><sup>1</sup></a> more.</p>',
      'Words<a href="https://a.co/n#fn1"><sup>1</sup></a> more.',
    ],
    [
      '<p>Words<a href="https://a.co/c"><span style="vertical-align:super">2</span></a> more.</p>',
      'Words<a href="https://a.co/c"><sup>2</sup></a> more.',
    ],
    ['<p><del><span style="text-decoration:line-through">Old plan</span></del></p>', '<del>Old plan</del>'],
    [
      '<p>Now <span style="text-decoration:line-through"><span style="text-decoration:line-through">$49</span></span></p>',
      'Now <del>$49</del>',
    ],
  ])('%s is drawn as it was', async (html, wanted) => {
    expect(renderMarkdown((await pastedMarkdown(html, 'words'))!)).toBe(`<p>${wanted}</p>\n`)
  })
  test('a list Notion writes as one list for each item is one tight list', () => {
    const importing = { fileTargets: true, appTargets: true, mediaLinks: true, plainTasks: true }
    const bullet = (words: string, inside = '') => `<ul class="bulleted-list"><li>${words}${inside}</li></ul>`
    const count = (at: number) => `<ol type="1" class="numbered-list" start="${at}"><li>n${at}</li></ol>`
    const read = (html: string) => htmlToMarkdown(`<div class="page-body">${html}</div>`, importing)
    expect(read(bullet('Milk') + bullet('Bread', bullet('Rye') + bullet('Spelt')) + bullet('Jam'))).toBe(
      '- Milk\n- Bread\n  - Rye\n  - Spelt\n- Jam',
    )
    expect(read(count(1) + count(2) + count(3))).toBe('1. n1\n2. n2\n3. n3')
  })
})
describe('cells written as text', () => {
  test('become a table', () => {
    expect(delimitedToTable('Name\tSize\nx|y\t1\nb\t2')).toBe(
      '| Name | Size |\n| --- | --- |\n| x\\|y | 1 |\n| b | 2 |',
    )
    expect(delimitedToTable('a,b,c\nd,e,f')).toBe('| a | b | c |\n| --- | --- | --- |\n| d | e | f |')
    expect(delimitedToTable('Name, Age, City\nBob, 3, Paris')).toContain('| Bob | 3 | Paris |')
  })
  test.each([
    'Just a sentence.',
    'One line\nAnother line',
    'Yes, it is\nNo, it is not',
    'Hello, world, again\nGoodbye, moon, soon',
    'We met on May 5, 2024, at noon, and left.\nThen on June 1, 2024, it rained, again.',
    'a\tb\n1',
    'a\nb\nc',
    '\tx := 1\n\ty := 2\n\treturn x + y',
  ])('%j is no table', (text) => {
    expect(delimitedToTable(text)).toBeNull()
  })
})
describe('an address pasted over words', () => {
  const URL = 'https://example.com/a?b=c'
  test.each([
    ['Read «the docs» first.', URL, `Read [the docs](${URL})‸ first.`],
    ['«here»', ` ${URL}\n`, `[here](${URL})‸`],
    ['«write»', 'mailto:a@b.ch', '[write](mailto:a@b.ch)‸'],
    ['«site»', 'www.orden.ch', '[site](https://www.orden.ch)‸'],
    ['«pen»', 'https://a.org/Nib_(pen)', '[pen](https://a.org/Nib_(pen))‸'],
    ['«pen»', 'https://a.ch/x)', '[pen](<https://a.ch/x)>)‸'],
    ['See «`fetch` docs» here', URL, `See [\`fetch\` docs](${URL})‸ here`],
    ['Call «`fetch`» now', URL, `Call [\`fetch\`](${URL})‸ now`],
    ['«some **bold** words»', URL, `[some **bold** words](${URL})‸`],
    ['see «a] b» now', URL, `see [a\\] b](${URL})‸ now`],
    ['«[x [y](https://a.ch) z»', URL, `[\\[x [y](https://a.ch) z](${URL})‸`],
    ['«a\\] `b]` [[c]] d»', URL, `[a\\] \`b]\` [[c]] d](${URL})‸`],
    ['«- item»\n', URL, `- [item](${URL})‸\n`],
    ['«# Title\n»next\n', URL, `# [Title](${URL})‸\nnext\n`],
    ['«one» «two»', URL, `[one](${URL})‸ [two](${URL})‸`],
  ])('%j links to %j', (marked, text, wanted) => {
    expect(landed(marked, text, linkedPaste)).toBe(wanted)
  })
  test.each([
    ['«words»', 'not an address'],
    ['«words»', `${URL} and more`],
    ['«words»', 'C:\\notes\\a.md'],
    ['wo‸rds', URL],
    ['«https://old.ch»', URL],
    ['Run `«npm»` now.', URL],
    ['```\n«let x»\n```\n', URL],
    ['    «indented code»\n', URL],
    ['[«te»xt](https://a.ch)', URL],
    ['[[«No»te]]', URL],
    ['$«x^2»$', URL],
    ['«some **bo»ld** words', URL],
    ['- «one\n- two»', URL],
    ['«one\n\ntwo»', URL],
  ])('%j is not linked to %j', (marked, text) => {
    expect(landed(marked, text, linkedPaste)).toBeNull()
  })
})
