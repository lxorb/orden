import { lexMarkdown } from '@orden/markdown'
import { rowsOf } from '@orden/markdown/links'
import { expect, test } from 'vitest'
import { ordenMarkdownParser } from './extensions'

const linesIn = (text: string, to: number) => text.slice(0, to).split('\n').length - 1
function block(kind: string, text: string, from: number, raw: string): string {
  const first = linesIn(text, from)
  const words = raw.trimEnd()
  return `${kind} ${first}-${first + linesIn(words, words.length)}`
}
const KINDS: [RegExp, string][] = [
  [/^(?:Paragraph|Task|text)$/i, 'words'],
  [/^(?:FencedCode|CodeBlock|code)$/, 'code'],
  [/^(?:ATXHeading\d|heading)$/, 'heading'],
  [/^(?:HorizontalRule|hr)$/, 'rule'],
  [/^(?:HTMLBlock|CommentBlock|ProcessingInstructionBlock|html)$/, 'html'],
  [/^(?:BulletList|OrderedList|list)$/, 'list'],
  [/^ListItem$/, 'item'],
  [/^(?:Table|Blockquote|BlockMath|FootnoteDef)$/i, ''],
  [/^(?:AbbrevDef|abbrDef)$/, 'abbreviation'],
  [/^(?:LinkReference|def)$/, 'reference'],
]
function kindOf(name: string): string | undefined {
  const found = KINDS.find(([names]) => names.test(name))
  return found && (found[1] || name.toLowerCase())
}
function editorBlocks(doc: string): string[] {
  const out: string[] = []
  ordenMarkdownParser.parse(doc).iterate({
    enter: ({ name, from, to, type }) => {
      const kind = kindOf(name)
      const at = name === 'Task' ? to - doc.slice(from + 3, to).trimStart().length : from
      if (kind) out.push(block(kind, doc, at, doc.slice(at, to)))
      return type.isTop || type.is('Block')
    },
  })
  return out
}
interface PageToken {
  type: string
  raw: string
  tokens?: PageToken[]
  items?: PageToken[]
}
function pageBlocks(doc: string): string[] {
  const out: string[] = []
  const read = (tokens: PageToken[], start: number) => {
    let at = start
    for (const { type, raw, tokens: inside = [], items = [] } of tokens) {
      const words = raw.trim()
      const from = doc.indexOf(words.split('\n', 1)[0] ?? '', at)
      const kind = kindOf(type)
      if (!kind) continue
      out.push(block(kind, doc, from, words))
      if (type === 'blockquote') read(inside, from + 1)
      let next = from
      for (const item of items) {
        const itemAt = doc.indexOf(item.raw, next)
        out.push(block('item', doc, itemAt, item.raw))
        read(item.tokens ?? [], itemAt + (/^\S+/.exec(item.raw)?.[0].length ?? 0))
        next = itemAt + item.raw.length
      }
      at = from + (doc.startsWith(words, from) ? words.length : 1)
    }
  }
  read(lexMarkdown(doc), 0)
  return out
}
function* notes(lines: readonly string[], many: number): Generator<string> {
  for (const one of lines) for (const two of lines) yield `${one}\n${two}`
  let seed = 7
  const below = (most: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * most)
  }
  for (let one = 0; one < many; one++) {
    yield Array.from({ length: 3 + below(4) }, () => lines[below(lines.length)] ?? '').join('\n')
  }
}
const FENCES = [
  'a',
  '',
  '# H',
  '- a',
  '  b',
  '    c',
  '1. d',
  '> q',
  '>',
  '```',
  '~~~',
  '```js',
  '````',
  '  ```',
  '- ```',
]
const NESTED = ['> ```', '> ~~~', '> - ```', '>   ```', '>\t```', '- > ```', '  > ```', '1. ```', '2) e', '-', '\tt']
const BLOCKS = [
  ['- ', '> - r', '- > s', '\tt', '>\tt', '-\tt', '- [ ] t', '- [x] u', '***', '===', 'text\n---'],
  ['| a | b |', '| - | - |', '| - | - |  ', '| 1 | 2 |', '| - |', 'a |', '> | a | b |', '> | - | - |', '  | - | - |'],
  ['$$', '- $$', '  $$', '> $$', '$$x$$', '[^1]: f', '[r]: u', '*[H]: x'],
  [
    '<div>',
    '</div>',
    '<b>x</b> y',
    '<br />',
    '<img src="a">',
    '<pre>',
    '</pre>',
    '<textarea>',
    '<!X',
    '<?x',
    '<!-- c -->',
  ],
].flat()
test('the page holds the blocks the editor shows, but for block names and definitions, pictures and contents drawn on their own', () => {
  for (const note of notes([...FENCES, ...BLOCKS], 6000)) {
    expect(pageBlocks(note), JSON.stringify(note)).toEqual(editorBlocks(note))
  }
})
test('the index finds the fences the editor shows', () => {
  for (const note of notes([...FENCES, ...NESTED], 6000)) {
    const code = note.split('\n').map(() => false)
    ordenMarkdownParser.parse(note).iterate({
      enter: ({ name, from, to }) => {
        if (name === 'FencedCode') code.fill(true, linesIn(note, from), linesIn(note, to) + 1)
      },
    })
    expect(
      rowsOf(note).map((row) => row.code?.fenced === true),
      JSON.stringify(note),
    ).toEqual(code)
  }
})
