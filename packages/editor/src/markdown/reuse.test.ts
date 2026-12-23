import { type Tree, TreeFragment } from '@lezer/common'
import { describe, expect, test } from 'vitest'
import { ordenMarkdownParser } from './extensions'
import { seeded } from '../../test/random'

interface Read {
  doc: string
  tree: Tree
}
const read = (doc: string): Read => ({ doc, tree: ordenMarkdownParser.parse(doc) })
function edited({ doc, tree }: Read, at: number, removed: number, inserted: string): Read {
  const next = doc.slice(0, at) + inserted + doc.slice(at + removed)
  const fragments = TreeFragment.applyChanges(TreeFragment.addTree(tree), [
    { fromA: at, toA: at + removed, fromB: at, toB: at + inserted.length },
  ])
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
const PIECES = [
  '- a\n',
  '- [ ] b\n',
  '  - c\n',
  '1. d\n',
  '> e\n',
  '\n',
  '\n\n',
  'para *x* [l](y)\nover lines\n',
  '```\n',
  '~~~\n',
  '    code\n',
  '    ',
  '# H\n',
  '---\n',
  'k: v\n',
  '| a | b |\n| - | - |\n',
  '<div>\n',
  '$$\n',
  '\n%%\nhidden\n%%\n\n',
  '%%',
  'words %% said\nover %% lines\n',
  '<!--',
  '-->',
]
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
  test('reads as a note opened anew does, at every key typed, cut and taken back', () => {
    const random = seeded(7)
    const piece = () => PIECES[random(PIECES.length)] ?? ''
    for (let round = 0; round < 80; round++) {
      const words = Array.from({ length: 10 + random(60) }, piece).join('')
      let now = read(round % 3 ? words : `---\ntitle: x\n---\n${words}`)
      const step = (at: number, removed: number, inserted: string) => {
        const before = now
        now = edited(before, at, removed, inserted)
        if (shape(now.tree) === shape(read(now.doc).tree)) return
        expect.fail(`${JSON.stringify(before.doc)} at ${at} without ${removed} with ${JSON.stringify(inserted)}`)
      }
      for (let turn = 0; turn < 10; turn++) {
        const anywhere = random(turn % 2 ? now.doc.length + 1 : 10)
        const at = Math.min(now.doc.length, random(2) ? anywhere : now.doc.lastIndexOf('\n', anywhere) + 1)
        const typed = piece()
        for (let key = 0; key < typed.length; key++) step(at + key, 0, typed[key] ?? '')
        if (random(2)) step(at, typed.length, '')
        const cut = Math.min(random(now.doc.length + 1), now.doc.length)
        step(cut, Math.min(1 + random(6), now.doc.length - cut), '')
      }
    }
  }, 60_000)
})
