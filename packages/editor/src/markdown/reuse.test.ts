import { DocInput } from '@codemirror/language'
import { Text } from '@codemirror/state'
import { type Tree, TreeFragment } from '@lezer/common'
import { describe, expect, test } from 'vitest'
import { outsideComments } from './comment-state'
import { ordenMarkdownParser } from './extensions'

interface Read {
  doc: string
  tree: Tree
}
const read = (doc: string): Read => ({ doc, tree: ordenMarkdownParser.parse(doc) })
function edited({ doc, tree }: Read, at: number, removed: number, inserted: string): Read {
  const next = doc.slice(0, at) + inserted + doc.slice(at + removed)
  const fragments = TreeFragment.applyChanges(
    TreeFragment.addTree(tree),
    [{ fromA: at, toA: at + removed, fromB: at, toB: at + inserted.length }],
    1,
  )
  return { doc: next, tree: ordenMarkdownParser.parse(next, fragments) }
}
function shape(tree: Tree): string {
  const out: string[] = []
  tree.iterate({ enter: (node) => void out.push(`${node.name} ${node.from}-${node.to}`) })
  return out.join('\n')
}
function itemAt(tree: Tree, pos: number): Tree | null {
  const cursor = tree.cursor()
  while (cursor.childAfter(pos)) if (cursor.name === 'ListItem' || cursor.name === 'Blockquote') return cursor.tree
  return null
}
const LISTS = {
  tasks: (i: number) => `- [${' x'[i % 2]}] task ${i} #t${i % 30}\n`,
  bullets: (i: number) => `- item ${i}\n`,
  ordered: (i: number) => `${i + 1}. item ${i}\n`,
  nested: (i: number) => `${'  '.repeat(i % 3)}- item ${i}\n`,
}
const LINES = ['', 'a', '- a', '  b', '> c', '```', '$$', '%%', 'd %% e', '<!-- f', '<pre>', '---', '| g |']
const notesOf = (lines: number): string[][] =>
  lines ? notesOf(lines - 1).flatMap((above) => LINES.map((line) => [...above, line])) : [[]]
describe('parsing again after an edit', () => {
  test.each(Object.entries(LISTS))('keeps the items of a long list of %s when the words after it change', (_, line) => {
    const items = Array.from({ length: 400 }, (_, i) => line(i))
    const before = read(`# K\n\n${items.join('')}\nend\n`)
    const inside = `# K\n\n${items.slice(0, 201).join('')}`.length
    expect(itemAt(before.tree, inside)).not.toBeNull()
    const after = edited(before, before.doc.length - 1, 0, 'q')
    expect(itemAt(after.tree, inside)).toBe(itemAt(before.tree, inside))
  })
  test('reads a table that lost its second line, far down a note, as words', () => {
    const start = `${'word '.repeat(46)}\n\npara\n| a | b |\n`
    const after = edited(read(`${start}| - | - |\n| c | d |`), start.length, '| - | - |\n'.length, '')
    expect(shape(after.tree)).toBe(shape(read(`${start}| c | d |`).tree))
  })
  test.each<[string, string, ...[at: number, removed: number, inserted: string][]]>([
    ['a comment whose end came nearer', '<!-- f\n| - |\n%% i\n---\n</pre>\nd %% e\n-->', [0, 0, 'a'], [34, 4, '']],
    ['a fence closed far below others left open', '\n```\n\n``` y\n```` x', [1, 0, '``` y\n'], [24, 0, '\n```']],
    ['a quote after a formula with a space behind it', '> c\n> $$x$$ ', [12, 0, '\n> c']],
    ['a quote that ends with a space', '- a\n> $$x$$ \n> c\n> $$x$$ ', [0, 4, '']],
    ['a first block whose first letters became others', 'ab\nc', [0, 2, '# ']],
    ['a quoted line with a tab, joined to the quote above it', '> # a\n\n>\t  b', [5, 1, '']],
  ])('reads %s as a note opened anew does', (_, doc, ...edits) => {
    const now = edits.reduce((before, edit) => edited(before, ...edit), read(doc))
    expect(shape(now.tree)).toBe(shape(read(now.doc).tree))
  })
  test('reads on from where a parse was stopped as a note opened anew does', () => {
    const doc = '> c\n> $$x$$ \n\n- a\n  b\n- a\n\n```\na\n```'
    for (let stop = 0; stop <= doc.length; stop++) {
      const parse = ordenMarkdownParser.startParse(doc)
      parse.stopAt(stop)
      let part: Tree | null = null
      while (!part) part = parse.advance()
      const whole = ordenMarkdownParser.parse(doc, TreeFragment.addTree(part, [], true))
      expect(shape(whole), `stopped at ${stop}`).toBe(shape(read(doc).tree))
    }
  })
  test.each([
    ['a comment', 'a <!-- b\n%% c', '-->', false],
    ['a fence', '```\n%%\n%% c', '```', true],
  ])('looks at %s again when what closes it far below goes', (_, first, last, whole) => {
    const open = Text.of([...first.split('\n'), ...Array.from({ length: 80 }, (_, at) => `d ${at}`), last])
    const cut = open.replace(open.length - last.length, open.length, Text.empty)
    const outside = (doc: Text) => outsideComments(new DocInput(doc), first.length - 4)
    expect([outside(open), outside(cut), outside(open)]).toEqual([whole, !whole, whole])
  })
  test.each([
    ['first', 2],
    ['second', 3],
  ])('looks again at what is indented below a table once its %s line makes none', (_, row) => {
    for (let at = 0; at < 74; at++) {
      const lines = Array.from({ length: 80 }, () => 'word')
      lines.splice(at, 6, '', '| a | b |', '|---|---|', '    x %% y', '    z %% y', '')
      const outside = (doc: Text) => outsideComments(new DocInput(doc), doc.line(at + 5).from)
      const table = Text.of(lines)
      expect(outside(table)).toBe(true)
      const { from, to } = table.line(at + row)
      const words = table.replace(from, to, Text.of(['word']))
      expect(outside(words), `at ${at}`).toBe(outside(Text.of(words.toString().split('\n'))))
    }
  })
  test('reads as a note opened anew does, whatever line is put in or taken out of whatever note', () => {
    const fresh = new Map<string, string>()
    const anew = (doc: string) => {
      const known = fresh.get(doc) ?? shape(read(doc).tree)
      fresh.set(doc, known)
      return known
    }
    for (const lines of notesOf(3)) {
      const before = read(lines.join('\n'))
      for (let at = 0, start = 0; at <= lines.length; start += (lines[at++]?.length ?? 0) + 1) {
        const line = lines[at]
        const edits = LINES.map((put) =>
          line === undefined ? edited(before, before.doc.length, 0, `\n${put}`) : edited(before, start, 0, `${put}\n`),
        )
        if (at < lines.length - 1) edits.push(edited(before, start, (line?.length ?? 0) + 1, ''))
        for (const now of edits)
          if (shape(now.tree) !== anew(now.doc))
            expect.fail(`${JSON.stringify(before.doc)} to ${JSON.stringify(now.doc)}`)
      }
    }
  }, 60_000)
})
