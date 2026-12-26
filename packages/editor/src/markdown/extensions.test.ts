import type { SyntaxNode } from '@lezer/common'
import { describe, expect, test } from 'vitest'
import { growth, GROWS_AT_MOST } from '../../../../scripts/growth'
import fenceTable from '../../../markdown/src/fence-table.json'
import { renderMarkdown } from '@orden/markdown'
import { rowsOf } from '@orden/markdown/links'
import { ordenMarkdownParser } from './extensions'

function tree(doc: string): string {
  const drawn = (node: SyntaxNode): string => {
    const text = doc.slice(node.from, node.to)
    const inside: string[] = []
    for (let one = node.firstChild; one; one = one.nextSibling) inside.push(drawn(one))
    if (inside.length) return `${node.name}(${inside.join(' ')})`
    return node.name.endsWith('Mark') ? text : `${node.name} ${JSON.stringify(text)}`
  }
  const { topNode } = ordenMarkdownParser.parse(doc)
  const blocks: string[] = []
  for (let one = topNode.firstChild; one; one = one.nextSibling) blocks.push(drawn(one))
  return blocks.join(' ')
}
const names = (doc: string, name: string) => {
  let count = 0
  ordenMarkdownParser.parse(doc).iterate({
    enter: (node) => {
      if (node.name === name) count++
    },
  })
  return count
}
describe('what a note is read as', () => {
  test.each([
    ['a ==marked== b', 'Paragraph(Highlight(== ==))'],
    ['a = b', 'Paragraph "a = b"'],
    ['see $x^2$ here, $x$ 1 is', 'Paragraph(InlineMath($ $) InlineMath($ $))'],
    [
      'costs $5 and $9, a $ b, from $5-$10 a head, $x$1',
      'Paragraph "costs $5 and $9, a $ b, from $5-$10 a head, $x$1"',
    ],
    ['$$\nE = mc^2\n$$\n', 'BlockMath($$ $$)'],
    ['$$E = mc^2$$\n', 'BlockMath($$ $$)'],
    ['Costs $$5 and $$6 in total.', 'Paragraph "Costs $$5 and $$6 in total."'],
    ['$$$$', 'Paragraph "$$$$"'],
    ['a $$ b $$ c', 'Paragraph "a $$ b $$ c"'],
    ['a $$b\n$$ c', 'Paragraph "a $$b\\n$$ c"'],
    ['The sum $$E = mc^2$$ sits here.', 'Paragraph(InlineMath($$ $$))'],
    ['Text above\n$$x + y$$\nText below', 'Paragraph "Text above" BlockMath($$ $$) Paragraph "Text below"'],
    ['Text above\n$$\nx + y\n$$\nText below', 'Paragraph "Text above" BlockMath($$ $$) Paragraph "Text below"'],
    [
      'Text above\n```js\nlet x = 1\n```\nText below',
      'Paragraph "Text above" FencedCode(``` CodeInfo "js" CodeText "let x = 1" ```) Paragraph "Text below"',
    ],
    ['Text above\n# A heading\nText below', 'Paragraph "Text above" ATXHeading1(#) Paragraph "Text below"'],
    ['I paid\nCosts $$5 and $$6 in total.', 'Paragraph "I paid\\nCosts $$5 and $$6 in total."'],
    ['I paid\n$$$$', 'Paragraph "I paid\\n$$$$"'],
    ['> $$\n> x\n> $$', 'Blockquote(> BlockMath($$ > > $$))'],
    ['- $$\n# W1\n$$', 'BulletList(ListItem(- Paragraph "$$")) ATXHeading1(#) Paragraph "$$"'],
    ['> $$\n> x\n\nafter', 'Blockquote(> Paragraph(>)) Paragraph "after"'],
    ['text[^1] more', 'Paragraph(FootnoteRef([^ FootnoteLabel "1" ]))'],
    ['[^1]: the note', 'FootnoteDef([^ FootnoteLabel "1" ]:)'],
    ['---\ntitle: Hi\n---\n\nbody', 'FrontMatter(--- ---) Paragraph "body"'],
    ['---\n\njust a rule', 'HorizontalRule "---" Paragraph "just a rule"'],
    [
      'intro\n\n---\ntitle: Hi\n---',
      'Paragraph "intro" HorizontalRule "---" Paragraph "title: Hi" HorizontalRule "---"',
    ],
    ['```\n# Title\n\nsome *emphasis* here', 'Paragraph "```" ATXHeading1(#) Paragraph(Emphasis(* *))'],
    ['text\n```', 'Paragraph "text" Paragraph "```"'],
    ['text\n$$', 'Paragraph "text\\n$$"'],
    ['text\n$$\nmore', 'Paragraph "text\\n$$\\nmore"'],
    ['> $$\na\n> $$\n> x\n> $$', 'Blockquote(> Paragraph "$$\\na" > BlockMath($$ > > $$))'],
    ['- $$\n$$\n# W1\n$$', 'BulletList(ListItem(- Paragraph "$$\\n$$")) ATXHeading1(#) Paragraph "$$"'],
    ['<img src="a.png">\n- b', 'Paragraph(HTMLTag "<img src=\\"a.png\\">") BulletList(ListItem(- Paragraph "b"))'],
    ['- ```\n  code\n  ```', 'BulletList(ListItem(- FencedCode(``` CodeText "code" ```)))'],
    ['> ```\n> code\n> ```', 'Blockquote(> FencedCode(``` > CodeText "code" > ```))'],
    ['```js\ncode\n``', 'Paragraph "```js\\ncode\\n``"'],
    ['~~~\ncode\n~~~', 'FencedCode(~~~ CodeText "code" ~~~)'],
    ['~~~\ncode\n```', 'Paragraph "~~~\\ncode" Paragraph "```"'],
    ['```\ncode\n~~~', 'Paragraph "```\\ncode" Paragraph "~~~"'],
    ['````\ncode\n```', 'Paragraph "````\\ncode" Paragraph "```"'],
    ['````\ncode\n```\n````', 'FencedCode(```` CodeText "code\\n```" ````)'],
    ['```js extra \ncode\n```', 'FencedCode(``` CodeInfo "js extra" CodeText "code" ```)'],
    ['```js`\ncode\n```', 'Paragraph "```js`\\ncode" Paragraph "```"'],
    ['~~~a`b\ncode\n~~~', 'FencedCode(~~~ CodeInfo "a`b" CodeText "code" ~~~)'],
    ['   ```\ncode\n   ```', 'FencedCode(``` CodeText "code" ```)'],
    ['```\ncode\n    ```', 'Paragraph(InlineCode(``` ```))'],
    ['    ```', 'CodeBlock(CodeText "```")'],
    ['- ```\n  code\n\nafter', 'BulletList(ListItem(- Paragraph "```\\n  code")) Paragraph "after"'],
    ['- ```\n  code\n\n```', 'BulletList(ListItem(- Paragraph "```\\n  code")) Paragraph "```"'],
    ['> ```\n> code\n\nafter', 'Blockquote(> Paragraph(>)) Paragraph "after"'],
    ['```\n\n```', 'FencedCode(``` CodeText "\\n" ```)'],
    ['~~~a\n\n~~~~\nx\n~~~~', 'FencedCode(~~~ CodeInfo "a" CodeText "\\n" ~~~~) Paragraph "x" Paragraph "~~~~"'],
    [
      '~~~a\n~~~~b\n```\ncode\n```\n~~~ c\n> ~~~\n> x\n> ~~~',
      'Paragraph "~~~a" Paragraph "~~~~b" FencedCode(``` CodeText "code" ```) Paragraph "~~~ c" Blockquote(> FencedCode(~~~ > CodeText "x" > ~~~))',
    ],
    ['a   \nb \nc    d  \ne', 'Paragraph(HardBreak "   \\n" HardBreak "  \\n")'],
    ['see https://a.b/(x)) and https://a.b/x).', 'Paragraph(URL "https://a.b/(x)" URL "https://a.b/x")'],
    [
      '[a](b(c)) [d](e (f)) *g [h](i)* **j**',
      'Paragraph(Link([ ] ( URL "b(c)" )) Link([ ] ( URL "e" LinkTitle "(f)" )) Emphasis(* Link([ ] ( URL "i" )) *) StrongEmphasis(** **))',
    ],
    ['[a](b (c(d)))', 'Paragraph(Link([ ]))'],
    [
      '[a [b](c) www.example.com] and [see www.example.com]',
      'Paragraph(Link([ ] ( URL "c" )) URL "www.example.com" Link([ URL "www.example.com" ]))',
    ],
    ['text\n-', 'Paragraph "text\\n-"'],
    ['text\n---', 'Paragraph "text" HorizontalRule "---"'],
    ['text\n===', 'Paragraph "text\\n==="'],
    ['one\ntwo\n---', 'Paragraph "one\\ntwo" HorizontalRule "---"'],
    ['> text\n> ---', 'Blockquote(> Paragraph "text" > HorizontalRule "---")'],
    ['- a\n  text\n  ---', 'BulletList(ListItem(- Paragraph "a\\n  text" HorizontalRule "---"))'],
    ['Term\n: text\n---', 'Paragraph "Term" DefinitionDetail(:) HorizontalRule "---"'],
    ['text\n- item', 'Paragraph "text" BulletList(ListItem(- Paragraph "item"))'],
  ])('%j', (doc, wanted) => expect(tree(doc)).toBe(wanted))
  test.each(fenceTable as [string, string, string[]][])(
    'the fences of %j, as every parser of a note reads them',
    (note) => {
      const text = note.replaceAll('\r\n', '\n')
      const lineOf = (at: number) => text.slice(0, at).split('\n').length - 1
      const lines = text.split('\n').map(() => 'w')
      ordenMarkdownParser.parse(text).iterate({
        enter: ({ name, from, to }) => {
          if (name === 'FencedCode') lines.fill('c', lineOf(from), lineOf(to) + 1)
        },
      })
      const shown = rowsOf(text).map((row) => (row.hidden || !row.code?.fenced ? 'w' : 'c'))
      expect(lines.join('')).toBe(shown.join(''))
    },
  )
  test.each([
    ['', ''],
    ['- ', '  '],
    ['> ', '> '],
    ['> [!note]\n> ', '> '],
  ])('the table the page draws after %j, whatever the line above it says and with rows of dashes', (first, rest) => {
    const above = ['', 'words', 'See [[Note|alias]]', '![[a.png|300]]', '`a|b`', '$|x|$', 'x | y | z', '| a |']
    for (const line of above.map((one) => one && `${one}\n`)) {
      for (const rows of [[], ['| - | - |'], ['| x | y |', '| - | - |', '| :-: | --- |', '| z | w |']]) {
        const table = ['| a | b |', '| - | - |', ...rows].join('\n')
        const doc = first + (line + table).replaceAll('\n', `\n${rest}`)
        const html = renderMarkdown(doc)
        const page = [html.split('<table>').length - 1, html.split('<tr>').length - 2]
        expect([names(doc, 'Table'), names(doc, 'TableRow'), ...page], doc).toEqual([1, rows.length, 1, rows.length])
      }
    }
  })
  test('lists and quotes 100 deep, as the page is drawn', () => {
    expect(names(`${'- '.repeat(150)}x\n`, 'ListItem')).toBe(100)
    expect(names(`${'- '.repeat(99)}x\n`, 'ListItem')).toBe(99)
    expect(names(`${'> '.repeat(150)}x\n`, 'Blockquote')).toBe(100)
  })
  test('a tab after a quote mark, on the first line and on those after it, as the page does', () => {
    const docs = [
      '> - a\n>\t- b',
      '> 1. a\n>\t- b',
      '>\t  b',
      '> # a\n>\t  b',
      '> a\n>\n>\t  b',
      '>\t\tb',
      '> a\n>\n>\t\tb',
    ]
    for (const doc of docs) {
      const html = renderMarkdown(doc)
      const page = ['<ul', '<ol', '<li', '<pre'].map((tag) => html.split(tag).length - 1)
      expect(
        ['BulletList', 'OrderedList', 'ListItem', 'CodeBlock'].map((name) => names(doc, name)),
        doc,
      ).toEqual(page)
    }
  })
  test('an address with 32 brackets in it, and no more', () => {
    const link = (deep: number) => `[a](${'('.repeat(deep)}b${')'.repeat(deep)})`
    expect([names(link(32), 'URL'), names(link(33), 'URL')]).toEqual([1, 0])
  })
})
describe('time that grows with its length is all it takes to read', () => {
  const repeated = (unit: string) => (length: number) => `${unit.repeat(Math.ceil(length / unit.length))}x\n`
  test.each<[string, number, ((length: number) => string)[]]>([
    [
      'fences that never close',
      2_000,
      [(count) => Array.from({ length: count }, (_, i) => `${'~'.repeat(3 + (i % 7))}a\n`).join('')],
    ],
    [
      'a long paragraph of addresses and brackets',
      5_000,
      [
        (count) =>
          Array.from({ length: count }, (_, i) => `12:00 [INFO] request ${i} url=https://a.co/${i}\n`).join(''),
      ],
    ],
    ['dollar signs that close nothing', 2_000, [(count) => `${'$5 and '.repeat(count)}or 1$2\n\n$x$\n`]],
    [
      'a run of spaces, or of brackets after an address',
      16_000,
      [(length) => `k${' '.repeat(length)}:\n`, (length) => `https://a.b/${')'.repeat(length)}\n`],
    ],
    ['marks of lists and quotes thousands deep', 16_000, ['- ', '* ', '1. ', '> ', '> - '].map(repeated)],
    [
      'what opens a link or emphasis',
      16_000,
      ['[a](', '![a](', '[a](x (', '*[a', '_[a', '*a_ [b ', '==a ', '%%a '].map(repeated),
    ],
    ['what closes a link nothing opened', 32_000, [']*', '_]', '*]', ']$', '`]', 'a] ', '[a] ]*'].map(repeated)],
  ])(
    '%s',
    (_what, length, notes) => {
      for (const note of notes)
        expect(
          growth((count) => ordenMarkdownParser.parse(note(count)), length),
          note(8),
        ).toBeLessThan(GROWS_AT_MOST)
    },
    120_000,
  )
})
