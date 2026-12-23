// @vitest-environment jsdom
import { undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { sectionOf } from '@orden/markdown/links'
import '@orden/markdown/eager'
import { describe, expect, test } from 'vitest'
import { noteState, noteView, shown } from '../../test/notes'
import { moveLineOver } from '../list-keys'
import {
  blockTargets,
  deleteBlocks,
  duplicateBlock,
  duplicateBlocks,
  indentBlocks,
  moveBlockDown,
  moveBlocks,
  moveBlockUp,
  outdentBlocks,
  turnBlocksInto,
} from './commands'
import { dropAt, landingMark } from './handle'
import { landing, moveBlock } from './move'
import type { BlockShape } from './shape'
import { blockAt, blocksIn } from './span'

type Act = (view: EditorView, at: number) => unknown
function ran(marked: string, act: Act): string {
  const view = noteView(marked)
  const before = view.state.doc.toString()
  act(view, view.state.selection.main.head)
  const after = view.state.doc.toString()
  undo(view)
  expect(view.state.doc.toString()).toBe(before)
  return after
}
const plain = (marked: string) => marked.replace(/[‸«»]/gu, '')
const up: Act = (view, at) => moveBlocks(view, at, -1)
const down: Act = (view, at) => moveBlocks(view, at, 1)
const rows = (act: Act, cases: readonly (readonly [marked: string, wanted: string])[]) =>
  test.each(cases)('%j', (marked, wanted) => expect(ran(marked, act)).toBe(wanted))
const TABLE = '| a |\n| - |\n| 1 |'
const FENCE = '```\ncode\n```'

describe('the blocks a note is made of', () => {
  const NOTE =
    '# One\n\nFirst words.\n\n- item one\n  - nested\n- item two\n\n> A quote\n> goes on\n\n```js\ncode()\n```\n\n# Two\n\nSecond.\n'
  const state = noteState(NOTE)
  test('are one to a line, outside in', () => {
    const kinds = blocksIn(state, 0, NOTE.length).map((span) => span.kind)
    expect(kinds).toEqual(['heading', 'paragraph', 'list', 'list', 'list', 'quote', 'code', 'heading', 'paragraph'])
  })
  test.each([
    ['# One', 'heading', NOTE.slice(0, NOTE.indexOf('\n\n# Two'))],
    ['First', 'paragraph', 'First words.'],
    ['nested', 'list', '  - nested'],
    ['item one', 'list', '- item one\n  - nested'],
    ['code()', 'code', '```js\ncode()\n```'],
    ['goes on', 'quote', '> A quote\n> goes on'],
  ])('the one at %j is a %s', (words, kind, wanted) => {
    const span = blockAt(state, NOTE.indexOf(words) + 1)
    expect(span?.kind).toBe(kind)
    expect(state.sliceDoc(span?.from, span?.to).trimEnd()).toBe(wanted)
  })
  test('an empty note has none', () => {
    expect(blockAt(noteState(''), 0)).toBeNull()
  })
})
describe('Move up', () => {
  rows(up, [
    ['- one\n- two\n\nB‸ravo words.\n', '- one\n\nBravo words.\n\n- two\n'],
    ['- one\n\nB‸ravo words.\n\n- two\n', 'Bravo words.\n\n- one\n- two\n'],
    ['- one\n- t‸wo\n\nBravo words.\n', '- two\n- one\n\nBravo words.\n'],
    ['- one\n\n- two\n\n- t‸hree\n\nBravo words.\n', '- one\n\n- three\n\n- two\n\nBravo words.\n'],
    ['- one\n\n- two\n\n- three\n\nB‸ravo words.\n', '- one\n\n- two\n\nBravo words.\n\n- three\n'],
    ['1. one\n2. two\n\nB‸ravo words.\n', '1. one\n\nBravo words.\n\n2. two\n'],
    ['1. one\n\nB‸ravo words.\n\n2. two\n', 'Bravo words.\n\n1. one\n2. two\n'],
    ['1. one\n2. two\n3. t‸hree\n', '1. one\n2. three\n3. two\n'],
    ['- [ ] one\n- [x] two\n\nB‸ravo words.\n', '- [ ] one\n\nBravo words.\n\n- [x] two\n'],
    ['- [ ] one\n- [x] t‸wo\n', '- [x] two\n- [ ] one\n'],
    ['- one\n  - nested\n\nB‸ravo words.\n', 'Bravo words.\n\n- one\n  - nested\n'],
    ['- one\n  - nested\n- t‸wo\n', '- two\n- one\n  - nested\n'],
    ['- one\n  - a\n  - ‸b\n- two\n', '- one\n  - b\n  - a\n- two\n'],
    ['- one\n  - n‸ested\n', '- nested\n- one\n'],
    ['- a\n\n  second words\n\n  f‸irst words\n\n- b\n', '- a\n\n  first words\n\n  second words\n\n- b\n'],
    ['> quoted\n- item\n\nB‸ravo words.\n', '> quoted\n\nBravo words.\n\n- item\n'],
    ['- one\n- two\n\n> q‸uoted\n', '- one\n\n> quoted\n\n- two\n'],
    ['Alpha.\n\n```js\na()\n\n‸b()\n```\n', '```js\na()\n\nb()\n```\n\nAlpha.\n'],
    ['- one\n- two\n\n```\nc‸ode\n```\n', '- one\n\n```\ncode\n```\n\n- two\n'],
    [`${TABLE}\n# Heading\n\nB‸ravo words.\n`, `${TABLE}\n\nBravo words.\n\n# Heading\n`],
    ['Alpha.\n\n| a‸ |\n| - |\n| 1 |\n', `${TABLE}\n\nAlpha.\n`],
    ['# One\n\nalpha\n\n# T‸wo\n\nbeta\n', '# Two\n\nbeta\n\n# One\n\nalpha\n'],
    ['# A\n\na\n\n## B\n\nb\n\n## C‸\n\nc\n', '# A\n\na\n\n## C\n\nc\n\n## B\n\nb\n'],
    ['# A\n\na\n\n## C‸\n\nc\n', '## C\n\nc\n\n# A\n\na\n'],
    ['# One\n\n# Two\n\na‸lpha\n\nbeta\n', '# One\n\nalpha\n\n# Two\n\nbeta\n'],
    ['- one\n- two\n\n## H‸eading\n', '- one\n\n## Heading\n\n- two\n'],
    ['---\ntitle: x\n---\n\nA‸lpha words.\n', '---\ntitle: x\n---\n\nAlpha words.\n'],
    ['‸a\n\nb\n', 'a\n\nb\n'],
    ['a\n\n‸b', 'b\n\na'],
    ['\n\na\n\n‸b\n', '\n\nb\n\na\n'],
    ['- one\n- two\n\nAl«pha words.\n\nBravo» words.\n', '- one\n\nAlpha words.\n\nBravo words.\n\n- two\n'],
    ['> a\n\n> ‸b', '> b\n\n> a'],
    ['> [!NOTE]\n> - milk\n> - e‸ggs', '> [!NOTE]\n> - eggs\n> - milk'],
    ['> intro\n>\n> first line\n> second line\n>\n> l‸ast', '> intro\n>\n> last\n>\n> first line\n> second line'],
    [`intro\n\n${TABLE}\n\n^id\n\ne‸nd`, `intro\n\nend\n\n${TABLE}\n\n^id`],
    ['x\n\n- a\n- b\n\n^id\n\ne‸nd', 'x\n\n- a\n\nend\n\n- b\n\n^id'],
    [`intro\n\n\`\`\`\nc‸ode\n\`\`\`\n\n^id\n\nnext`, `${FENCE}\n\n^id\n\nintro\n\nnext`],
    ['intro\n\n- «a\n- b»\n\n^id\n\nnext', '- a\n- b\n\n^id\n\nintro\n\nnext'],
  ])
})
describe('Move down', () => {
  rows(down, [
    ['B‸ravo words.\n\n- one\n- two\n', '- one\n\nBravo words.\n\n- two\n'],
    ['- one\n\nB‸ravo words.\n\n- two\n', '- one\n- two\n\nBravo words.\n'],
    ['- one\n- t‸wo\n\nBravo words.\n', '- one\n\nBravo words.\n\n- two\n'],
    ['- o‸ne\n- two\n- three\n', '- two\n- one\n- three\n'],
    ['- b‸ullet\n\n1. one\n2. two\n', '1. one\n- bullet\n\n2. two\n'],
    ['B‸ravo words.\n\n- one\n  - nested\n- two\n', '- one\n  - nested\n\nBravo words.\n\n- two\n'],
    ['- one\n  - two\n    - t‸hree\n\nBravo.\n', '- one\n  - two\n\nBravo.\n\n- three\n'],
    ['- one\n  - t‸wo\n    more of two\n  - three\n- four\n', '- one\n  - three\n  - two\n    more of two\n- four\n'],
    ['- one\n  - two\n    m‸ore of two\n  - three\n- four\n', '- one\n  - three\n  - two\n    more of two\n- four\n'],
    ['- a\n\n  f‸irst words\n\n  second words\n\n- b\n', '- a\n\n  second words\n\n  first words\n\n- b\n'],
    [
      '- step\n\n  ```sh\n  n‸pm i\n  ```\n\n  then\n\n- next\n',
      '- step\n\n  then\n\n  ```sh\n  npm i\n  ```\n\n- next\n',
    ],
    ['# O‸ne\n\nalpha\n\n# Two\n\nbeta\n', '# Two\n\nbeta\n\n# One\n\nalpha\n'],
    ['# One\n\na‸lpha\n\n# Two\n\nbeta\n', '# One\n\n# Two\n\nalpha\n\nbeta\n'],
    ['---\ntitle: x\n---\n\nA‸lpha.\n\nBravo.\n', '---\ntitle: x\n---\n\nBravo.\n\nAlpha.\n'],
    ['‸a\n\nb', 'b\n\na'],
    ['a\n\n‸b\n', 'a\n\nb\n'],
    ['‸a\n\nb\n\n\n', 'b\n\na\n\n\n'],
    ['«a\n\nb»\n\nc\n\nd\n', 'c\n\na\n\nb\n\nd\n'],
    ['C‸laim.[^1]\n[^1]: Smith, 2020.\n\nNext', '[^1]: Smith, 2020.\n\nClaim.[^1]\n\nNext'],
    ['> [!NOTE]\n> x\n>\n> o‸ne\n>\n> two\n\nafter', '> [!NOTE]\n> x\n>\n> two\n>\n> one\n\nafter'],
    ['| a‸ |\n| - |\n| 1 |\n\n^id\n\nnext\n\nlast', `next\n\n${TABLE}\n\n^id\n\nlast`],
    [`i‸ntro\n\n${TABLE}\n\n^id\n\nnext`, `${TABLE}\n\n^id\n\nintro\n\nnext`],
    ['- ‸x\n\n^id\n\nnext\n\nlast', 'next\n\n- x\n\n^id\n\nlast'],
    ['- ‸a\n- b\n\n^id\n\nnext', '- b\n- a\n\n^id\n\nnext'],
    ['- a\n  - ‸a1\n  - a2\n\n^id\n\nnext', '- a\n  - a2\n  - a1\n\n^id\n\nnext'],
    ['> a\n>\n> ‸b\n\n^id\n\nnext', '> a\n\n^id\n\nb\n\nnext'],
  ])
  test('Alt-Down on a line above a named table does not land between the table and its id', () => {
    expect(ran(`‸x\n\n${TABLE}\n\n^id\n\nend`, (view) => moveLineOver(1)(view))).toBe(`\nx\n${TABLE}\n\n^id\n\nend`)
  })
})
describe('Duplicate', () => {
  rows(duplicateBlocks, [
    ['a\n\n‸b\n\nc\n', 'a\n\nb\n\nb\n\nc\n'],
    ['> A quote\n> g‸oes on\n', '> A quote\n> goes on\n\n> A quote\n> goes on\n'],
    ['«# H\n\npara»', '# H\n\npara\n\n# H\n\npara'],
    ['«- a\n  - b»\n', '- a\n  - b\n- a\n  - b\n'],
    ['> [!TIP]\n> one\n>\n> t‸wo\n\nafter', '> [!TIP]\n> one\n>\n> two\n>\n> two\n\nafter'],
    [
      '- step\n\n  ```sh\n  n‸pm i\n  ```\n\n  then\n',
      '- step\n\n  ```sh\n  npm i\n  ```\n\n  ```sh\n  npm i\n  ```\n\n  then\n',
    ],
    ['«- a\n- b»\n\n^id\n\nnext', '- a\n- a\n- b\n- b\n\n^id\n\nnext'],
    ['«- a\n- b\n  - b1»\n\n^id\n\nnext', '- a\n- a\n- b\n  - b1\n- b\n  - b1\n\n^id\n\nnext'],
  ])
})
describe('Delete', () => {
  rows(deleteBlocks, [
    ['# One\n\nF‸irst.\n\nSecond.\n', '# One\n\nSecond.\n'],
    ['«First.\n\nSecond.»\n\nLast.\n', 'Last.\n'],
    ['> [!NOTE]\n> - milk\n> - e‸ggs\n> - bread', '> [!NOTE]\n> - milk\n> - bread'],
    ['> one\n>\n> t‸wo\n>\n> three', '> one\n>\n> three'],
    ['> intro\n>\n> first line\n> s‸econd line\n>\n> last', '> intro\n>\n> last'],
    ['> a\n\np‸ara\n\n> b', '> a\n\n> b'],
    ['intro\n\n```\nc‸ode\n```\n\n^id\n\nnext', 'intro\n\nnext'],
    ['intro\n\n- «a\n- b»\n\n^id\n\nnext', 'intro\n\nnext'],
    ['> a\n>\n> ‸b\n\n^id\n\nnext', '> a\n\n^id\n\nnext'],
    ['- a\n\n  ‸b\n\n^id\n\nnext', '- a\n\n^id\n\nnext'],
  ])
})
describe('Turn into', () => {
  const THREE = '«First.\n\nSecond.\n\n```js\ncode()\n```\n\nLast.»\n'
  const wrapped = (one: string, two: string, last: string) =>
    `${one}First.\n\n${two}Second.\n\n\`\`\`js\ncode()\n\`\`\`\n\n${last}Last.\n`
  const SECTION = '# H‸ead\n\npara\n\n- item a\n\n> quoted\n\n## Sub\n\nunder\n'
  const LID = 'intro\n\n- «a\n- b\n\n^id»\n\nnext'
  test.each<[string, BlockShape, string]>([
    [THREE, 'bullet', wrapped('- ', '- ', '- ')],
    [THREE, 'numbered', wrapped('1. ', '2. ', '3. ')],
    [THREE, 'task', wrapped('- [ ] ', '- [ ] ', '- [ ] ')],
    [THREE, 'quote', wrapped('> ', '> ', '> ')],
    [THREE, 'heading3', wrapped('### ', '### ', '### ')],
    ['«- First.\n\n- Second.»\n', 'paragraph', 'First.\n\nSecond.\n'],
    ['«- First.\n\n- Second.»\n', 'bullet', '- First.\n\n- Second.\n'],
    ['«One line\nand another»\n', 'heading1', '# One line\nand another\n'],
    ['O‸ne line\nand another\n', 'bullet', '- One line\n  and another\n'],
    [SECTION, 'heading2', plain(SECTION).replace('# Head', '## Head')],
    [SECTION, 'bullet', plain(SECTION).replace('# Head', '- Head')],
    ['## 1. I‸ntroduction\n', 'heading1', '# 1. Introduction\n'],
    ['## 2‸024. Review\n', 'paragraph', '2024. Review\n'],
    ['We m‸et in\n2024. It went well.\n', 'quote', '> We met in\n> 2024. It went well.\n'],
    ['T‸itle\n---\n\nb\n', 'heading2', '## Title\n---\n\nb\n'],
    ['T‸itle\n---\n\nb\n', 'bullet', '- Title\n---\n\nb\n'],
    ['- o‸ne\n\n  ```\n  - code\n  ```\n', 'task', '- [ ] one\n\n  ```\n  - code\n  ```\n'],
    ['- ‸a\n  more words\n', 'task', '- [ ] a\n  more words\n'],
    ['- [x] d«one\n- plain»\n', 'task', '- [x] done\n- [ ] plain\n'],
    ['- [x] d‸one\n', 'task', '- [x] done\n'],
    ['- ‸a\n\n  second paragraph\n', 'numbered', '1. a\n\n   second paragraph\n'],
    ['- ‸a\n  > note\n- b', 'numbered', '1. a\n   > note\n- b'],
    ['«- a\n  - b\n    - c\n  - d\n- e»\n', 'numbered', '1. a\n   1. b\n      1. c\n   2. d\n2. e\n'],
    ['- ‸a\n  - b\n- c\n', 'paragraph', 'a\n- b\n- c\n'],
    ['- [ ] P‸ack\n  - [ ] socks\n', 'paragraph', 'Pack\n- [ ] socks\n'],
    ['Steps:\n\n1. P‸reheat\n2. Mix\n3. Bake\n', 'paragraph', 'Steps:\n\nPreheat\n\n1. Mix\n2. Bake\n'],
    ['Steps:\n\n1. P‸reheat\n2. Mix\n3. Bake\n', 'quote', 'Steps:\n\n> Preheat\n\n1. Mix\n2. Bake\n'],
    ['> [!NOTE]\n> 1. P‸reheat\n> 2. Mix', 'paragraph', '> [!NOTE]\n> Preheat\n>\n> 1. Mix'],
    [
      '> [!NOTE]\n> - Cake\n>   1. P‸reheat\n>   2. Mix',
      'paragraph',
      '> [!NOTE]\n> - Cake\n>   Preheat\n>\n>   1. Mix',
    ],
    ['‸> 1. Preheat\n> 2. Mix\n\nend', 'paragraph', '1. Preheat\n2. Mix\n\nend'],
    ['> [!NOTE]\n> one\n>\n> t‸wo', 'heading2', '> [!NOTE]\n> one\n>\n> ## two'],
    ['> [!NOTE]\n> - one\n> - t‸wo', 'numbered', '> [!NOTE]\n> - one\n> 1. two'],
    ['> intro\n>\n> first\n> s‸econd\n>\n> last', 'heading2', '> intro\n>\n> ## first\n> second\n>\n> last'],
    ['a\n\n> F‸irst.\n>\n> Second.\n\nb', 'paragraph', 'a\n\nFirst.\n\nSecond.\n\nb'],
    ['a\n\n> F‸irst.\n>\n> Second.\n\nb', 'bullet', 'a\n\n- First.\n\n- Second.\n\nb'],
    ['«Intro.\n\n> First.\n>\n> Second.»', 'quote', '> Intro.\n\n> First.\n>\n> Second.'],
    ['> [!note] Title\n> B‸ody.\n>\n> More.\n\nAfter.', 'quote', '> [!note] Title\n> Body.\n>\n> More.\n\nAfter.'],
    [LID, 'numbered', 'intro\n\n1. a\n2. b\n\n^id\n\nnext'],
    [LID, 'quote', 'intro\n\n> a\n> b\n\n^id\n\nnext'],
    ['> ‸a\n\n^id\n\nnext', 'bullet', '- a\n\n^id\n\nnext'],
    ['p‸ara\n\n^id\n\nnext', 'quote', '> para\n\n^id\n\nnext'],
  ])('%j %s', (marked, shape, wanted) => {
    expect(ran(marked, (view, at) => turnBlocksInto(view, at, shape))).toBe(wanted)
  })
})
test('indenting takes every block picked a step in, and outdenting back out', () => {
  expect(ran('«a\n\nb»\n', indentBlocks)).toBe('  a\n\n  b\n')
  expect(ran('«  a\n\n  b»\n', outdentBlocks)).toBe('a\n\nb\n')
})
test('from a key, the block the caret is in; and nothing in a note nobody may write in', () => {
  expect(ran('a\n\n‸b\n\nc\n', duplicateBlock)).toBe('a\n\nb\n\nb\n\nc\n')
  expect(ran('a\n\n‸b\n\nc\n', moveBlockUp)).toBe('b\n\na\n\nc\n')
  const view = noteView('‸a\n\nb\n', { extensions: [EditorState.readOnly.of(true)] })
  expect([duplicateBlock(view), moveBlockDown(view)]).toEqual([false, false])
  expect(view.state.doc.toString()).toBe('a\n\nb\n')
})
describe('the caret', () => {
  test.each<[string, Act, string]>([
    ['- one\n  - nested ‸words\n', up, '- nested ‸words\n- one\n'],
    ['- milk\n- ‸eggs\n- bread\n', duplicateBlocks, '- milk\n- eggs\n- ‸eggs\n- bread\n'],
    ['- [ ] milk\n- [ ] ‸eggs\n', duplicateBlocks, '- [ ] milk\n- [ ] eggs\n- [ ] ‸eggs\n'],
    ['- milk\n- ‸eggs\n- bread\n', deleteBlocks, '- milk\n- ‸bread\n'],
    ['milk\n\n‸eggs\n', (view, at) => turnBlocksInto(view, at, 'bullet'), 'milk\n\n- ‸eggs\n'],
  ])('of %j stays with its words, past the hidden marker', (marked, act, wanted) => {
    const view = noteView(marked)
    act(view, view.state.selection.main.head)
    expect(shown(view.state)).toBe(wanted)
  })
})
describe('a link to a block', () => {
  const linked = (marked: string) => {
    const view = noteView(marked)
    const targets = blockTargets(view, view.state.selection.main.head)
    const text = view.state.doc.toString()
    const named = targets.reduce((out, one, at) => out.replace(one.slice(1), `^ID${at || ''}`), text)
    return { targets, text, named }
  }
  test.each([
    ['«First.\n\nSecond.»\n', 'First. ^ID\n\nSecond. ^ID1\n'],
    ['a\n\n```py\nc‸ode\n```\n\nb\n', 'a\n\n```py\ncode\n```\n\n^ID\n\nb\n'],
    ['| a |\n| - |\n| 1‸ |\n\nb\n', `${TABLE}\n\n^ID\n\nb\n`],
    ['$$\na\n\n‸b\n$$\n', '$$\na\n\nb\n$$\n\n^ID\n'],
    ['-‸--\nb\n', '---\n\n^ID\n\nb\n'],
    ['> ‸```\n> x\n> ```\n', '> ```\n> x\n> ```\n\n^ID\n'],
    ['1. a\n\n   ‸```js\n   x()\n   ```\n2. b\n', '1. a ^ID\n\n   ```js\n   x()\n   ```\n2. b\n'],
    ['- ```‸js\n  x()\n  ```\n- b\n', '- ```js\n  x()\n  ```\n\n  ^ID\n\n- b\n'],
    ['- Formula:\n  ‸$$\n  x^2\n  $$\n- Next\n', '- Formula: ^ID\n  $$\n  x^2\n  $$\n- Next\n'],
    ['- Data:\n\n  ‸| a |\n  | - |\n  | 1 |\n- Next\n', '- Data:\n\n  | a |\n  | - |\n  | 1 |\n\n  ^ID\n\n- Next\n'],
    ['- ‸a\n  more\n  - nested\n- b\n', '- a\n  more ^ID\n  - nested\n- b\n'],
    ['- a\n- ‸b\n\n^lid\n\nnext', '- a\n- b ^ID\n\n^lid\n\nnext'],
  ])('%j writes the name where the block holds it', (marked, wanted) => {
    const { targets, text, named } = linked(marked)
    expect(named).toBe(wanted)
    for (const target of targets) expect(sectionOf(text, { heading: null, block: target.slice(2) })).not.toBeNull()
  })
  test.each([
    ['# O‸ne\n\nwords\n', '#One'],
    ['a\n\n```\nc‸ode\n```\n\n^abc\n\nb\n', '#^abc'],
    ['a\n\n```\n‸x\n``` ^abc\n\nb\n', '#^abc'],
    ['p‸ara\n\n^have\n\nb\n', '#^have'],
    ['---\nt‸itle: x\n---\n\nb\n', undefined],
    ['a\n\n```\n‸x\n', undefined],
  ])('%j writes nothing where there is a name, or no place for one', (marked, target) => {
    const { targets, text } = linked(marked)
    expect(targets).toEqual(target ? [target] : [])
    expect(text).toBe(plain(marked))
  })
  test('on indented code takes no name from a fence after it', () => {
    expect(linked('  ‸  a\n\n```\nb\n``` ^abc\n').targets).not.toContain('#^abc')
  })
})
describe('a block carried by its handle', () => {
  function carried(marked: string, onto: string, upper: boolean) {
    const state = noteState(marked)
    const doc = state.doc.toString()
    const span = blockAt(state, state.selection.main.head)
    const at = dropAt(state, onto ? doc.indexOf(onto) : doc.length, () => upper)
    const to = span && at !== null ? landing(state, span, at) : null
    const edit = span && to !== null ? moveBlock(state, span, to) : null
    if (to === null || !edit) return { text: doc, mark: null }
    const { line, under } = landingMark(state, to)
    return {
      text: state.update({ changes: edit.changes }).state.doc.toString(),
      mark: `${under ? 'under' : 'over'} ${line.text}`,
    }
  }
  test.each([
    ['one\n\ntwo:\n- a\n- ‸b\n- c\n\n\n', '- c', false, 'under - c', 'one\n\ntwo:\n- a\n- c\n- b\n\n\n'],
    ['one\n\ntwo:\n- a\n- ‸b\n- c\n\n\n', '', true, 'under - c', 'one\n\ntwo:\n- a\n- c\n- b\n\n\n'],
    ['one\n\ntwo:\n- a\n- ‸b\n- c\n', '\ntwo', true, 'over two:', 'one\n\n- b\n\ntwo:\n- a\n- c\n'],
    ['one\n\ntwo\n\n‸three\n', 'one', true, 'over one', 'three\n\none\n\ntwo\n'],
    ['- a\n- b\n- ‸c\n', '- a', false, 'over - b', '- a\n- c\n- b\n'],
    ['- one\n  - nested\n\nB‸ravo.\n', '  - nested', true, 'over - one', 'Bravo.\n\n- one\n  - nested\n'],
    ['---\nx: 1\n---\n\nAlpha.\n\nB‸ravo.\n', '---', true, 'over Alpha.', '---\nx: 1\n---\n\nBravo.\n\nAlpha.\n'],
    [`intro\n\n${TABLE}\n\n^id\n\n‸end`, '^id', true, `over | a |`, `intro\n\nend\n\n${TABLE}\n\n^id`],
    ['intro\n\nwords\n\n^id\n\n‸end', '^id', true, 'over words', 'intro\n\nend\n\nwords\n\n^id'],
    ['> A ‸quote\n> goes on\n\nend', '> A', true, null, '> A quote\n> goes on\n\nend'],
    ['---\n‸x: 1\n---\n\nAlpha.\n', '', false, null, '---\nx: 1\n---\n\nAlpha.\n'],
  ])('%j onto %j (upper half: %s) is drawn and lands %j', (marked, onto, upper, mark, text) => {
    expect(carried(marked, onto, upper)).toEqual({ text, mark })
  })
})
