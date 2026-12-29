// @vitest-environment jsdom
import { beforeAll, describe, expect, test } from 'vitest'
import { linearly } from '../../../scripts/growth'
import { after, noteState, noteView, refuses, shown, turns, typed } from '../test/notes'
import {
  calloutSign,
  closeFence,
  insertAiBlock,
  insertCallout,
  insertCodeFence,
  insertFootnote,
  insertHorizontalRule,
  insertLink,
  insertMathBlock,
  insertTable,
  insertToc,
  setCalloutSign,
  setHeading,
  shiftHeading,
  tickTaskAtCaret,
  toggleBulletList,
  toggleOrderedList,
  toggleQuote,
  toggleTask,
  toggleTaskList,
} from './commands'
import { insertComment } from './marking'
import { selectWord } from './keymap'
import { loadLineCommands } from './line-door'
import { indentItems, moveLineOver, outdentItems } from './list-keys'

beforeAll(loadLineCommands)
const TABLE = '| a | b |\n| - | - |\n| 1 | 2 |\n| 5 | 6 |'
const CELL = '| Column 1 |\n| --- |\n|     |'
describe('a heading', () => {
  turns(setHeading(2), [
    ['‸Title', '## ‸Title'],
    ['## ‸Title', '‸Title'],
    ['### ‸Title', '## ‸Title'],
    ['«## One\nTwo»', '## One\n## Two'],
    ['«## One\n## Two»', 'One\nTwo'],
    ['«a\n»b\nc', '## a\nb\nc'],
    ['- ite‸m', '## ite‸m'],
    ['1. ite‸m', '## ite‸m'],
    ['- [ ] ite‸m', '## ite‸m'],
    ['> > Ti‸tle', '> > ## Ti‸tle'],
    ['> ## Ti‸tle', '> Ti‸tle'],
    ['a\n‸\nb', 'a\n## ‸\nb'],
    ['- # It‸em', '- ## It‸em'],
    ['- a\n\n  ## ‸b', '- a\n\n  ‸b'],
    ['- a\n\n  ‸b', '- a\n\n  ## ‸b'],
    ['> [!NOTE] Ti‸tle', '> [!NOTE] ## Ti‸tle'],
    ...['---\ntitle: x\n---', '$$\nx\n$$', '<div>\nhi\n</div>', '```js\nx\n```', TABLE].map(
      (kept): [string, string] => [`«${kept}\n\na\n\nb»`, `${kept}\n\n## a\n\n## b`],
    ),
    ...['---\nti‸tle: x\n---\n', '```\nco‸de\n```', '| a |\n| - |\n| 1‸ |'].map((kept): [string, string] => [
      kept,
      kept,
    ]),
  ])
  turns(setHeading(0), [
    ['### ‸Title', '‸Title'],
    ['- # It‸em', '- It‸em'],
  ])
  turns(shiftHeading(1), [
    ['- it‸em', '# it‸em'],
    ['- [ ] ta‸sk', '# ta‸sk'],
    ['- # It‸em', '- ## It‸em'],
    ['> [!NOTE] Ti‸tle', '> [!NOTE] # Ti‸tle'],
    ['| a |\n| - |\n| 1‸ |', '| a |\n| - |\n| 1‸ |'],
    [`«---\ntitle: x\n---\n\na\n\n${TABLE}»`, `---\ntitle: x\n---\n\n# a\n\n${TABLE}`],
    ['## ‸Title', '### ‸Title'],
    ['###### ‸Title', '###### ‸Title'],
    ['> ## ‸Title', '> ### ‸Title'],
    ['> Ti‸tle', '> # Ti‸tle'],
  ])
  turns(shiftHeading(-1), [
    ['## ‸Title', '# ‸Title'],
    ['‸Title', '‸Title'],
  ])
})
describe('a bullet list', () => {
  turns(toggleBulletList, [
    ['‸item', '- ‸item'],
    ['- ‸item', '‸item'],
    ['‸', '- ‸'],
    ['a\n‸\nb', 'a\n- ‸\nb'],
    ['«1. one\n2. two»', '- one\n- two'],
    ['«- a\n  - b\nc»', '- a\n  - b\n- c'],
    ['«- a\n  - [ ] b\n  - c»', 'a\nb\nc'],
    ['«a\nb\n»c', '- a\n- b\nc'],
    ['«1. [x] a\n   1. b»', '- [x] a\n  - b'],
    ['«9. a\n10. b\n    - c\n        - d»', '- a\n- b\n  - c\n      - d'],
    ['«a\n  b»', '- a\n  - b'],
    ['«1. a\n\t- b»', '- a\n\t- b'],
    ['‸1. a\n2. w\n   - ‸x', '- a\n1. w\n   - x'],
    ['‸- a\n    - b', 'a\n- b'],
    ['‸- a\n\n    b', 'a\n\nb'],
    ['‸- [ ] a\n\n      code', 'a\n\n    code'],
    ['- [ ] project\n  - [ ] ‸step\n    - [ ] sub\n- [ ] other', '- [ ] project\n  step\n  - [ ] sub\n- [ ] other'],
    ['«- a\n\n    - b»', 'a\n\nb'],
    ['«- a\n  ```\n  x\n  ```\n- b»', 'a\n```\nx\n```\nb'],
    ['«a\n\nb»', '- a\n\n- b'],
    ['«- a\n  - b\n  c»', 'a\nb\nc'],
    ['> ‸one', '> - ‸one'],
    ['> - ‸one', '> ‸one'],
    ['```\n‸\n```', '```\n‸\n```'],
    ['«<img src="p.png">»', '- <img src="p.png">'],
    ['«a\n```\n1. x\n```\nb»', '- a\n```\n1. x\n```\n- b'],
    ['«- a\n```\n- x\n```\n- b»', 'a\n```\n- x\n```\nb'],
    ['«---\nt: 1\n---\na»', '---\nt: 1\n---\n- a'],
  ])
})
describe('a numbered list', () => {
  turns(toggleOrderedList, [
    ['«one\ntwo\nthree»', '1. one\n2. two\n3. three'],
    ['«- one\n- two»', '1. one\n2. two'],
    ['«- [ ] a\n  - b\n- c»', '1. [ ] a\n   1. b\n2. c'],
    ['«- a\n  - b\n    - c»', '1. a\n   1. b\n      1. c'],
    ['«- a\n\t- b»', '1. a\n\t 1. b'],
    ['‸- a\n  - b\n    c\nd', '1. a\n   - b\n     c\nd'],
    ['«> - a\n- b»', '> 1. a\n1. b'],
    ['‸- a\n  > x\n  >\n  > y', '1. a\n   > x\n   >\n   > y'],
    ['‸10. a\n    - b', 'a\n- b'],
    ['‸1. a\n2. b\n3. c', 'a\n1. b\n2. c'],
    ['‸- a\n- b\n‸- c', '1. a\n- b\n1. c'],
    ['1. a\n2. ‸b\n\n   more\n3. c', '1. a\nb\n\nmore\n1. c'],
    ['1. a\n2. ‸b\n3. c', '1. a\nb\n2. c'],
    ['‸1) a\n2) b\n1. x\n2. y', 'a\n1) b\n1. x\n2. y'],
    ['«- a long\n  wraps\n- b»', '1. a long\n   wraps\n2. b'],
    ['«- a\n\n- b»', '1. a\n\n2. b'],
    ['«- a\n  > - x\n  >   - y\n- b»', '1. a\n   > 1. x\n   >    1. y\n2. b'],
    ['«> one\n> two»', '> 1. one\n> 2. two'],
    ['> > 1. ‸one', '> > ‸one'],
    ['«1. a\n   1. b\n2. c»', 'a\nb\nc'],
    ['1. [ ] ‸a', '‸a'],
    [`«${TABLE}»`, TABLE],
  ])
})
describe('a task list', () => {
  turns(toggleTaskList, [
    ['«one\ntwo»', '- [ ] one\n- [ ] two'],
    ['  - ‸one', '  - [ ] ‸one'],
    ['1. ‸one', '- [ ] ‸one'],
    ['«- [ ] one\n- [x] two»', 'one\ntwo'],
    ['«- [x] one\ntwo»', '- [ ] one\n- [ ] two'],
    ['> > - ‸c', '> > - [ ] ‸c'],
    ['> - [ ] ‸c', '> ‸c'],
    ['«- [ ] a\n  more\n- [ ] b»', 'a\nmore\nb'],
    ['«- a\n  ```\n  x\n  ```\n- b»', '- [ ] a\n  ```\n  x\n  ```\n- [ ] b'],
    ['«> a\n>\n> b»', '> - [ ] a\n>\n> - [ ] b'],
  ])
})
describe('ticking', () => {
  turns(toggleTask, [
    ['- [ ] wash‸ up', '- [x] wash‸ up'],
    ['- [x] wash‸ up', '- [ ] wash‸ up'],
    ['- [🎉] wash‸ up', '- [ ] wash‸ up'],
    ['«- [ ] one\n- [ ] two»', '- [x] one\n- [x] two'],
    ['«- [ ] one\ntwo»', '- [x] one\n- [ ] two'],
    ['«- [ ] a\n  more»', '- [x] a\n  more'],
    ['«a\n\nb»', '- [ ] a\n\n- [ ] b'],
    ['just words‸', '- [ ] just words‸'],
    ['  - a bullet‸', '  - [ ] a bullet‸'],
    ['1. a number‸', '- [ ] a number‸'],
    ['‸', '- [ ] ‸'],
  ])
  refuses(toggleTask, [
    '```\n- [ ] code‸\n```',
    '# A heading‸',
    '> quoted‸',
    '| a |\n| - |\n| 1‸ |',
    '- a\n  ```\n  x‸\n  ```',
    '- a\n\n      co‸de',
  ])
  turns(tickTaskAtCaret, [
    ['‸- [ ] wash up', '‸- [x] wash up'],
    ['- [x] wash up‸', '- [ ] wash up‸'],
    ['- [ ] one\n  - [ ] t‸wo', '- [ ] one\n  - [x] t‸wo'],
  ])
  refuses(tickTaskAtCaret, [
    'just words‸',
    '- a bullet‸',
    '1. a number‸',
    '‸',
    '```\n- [ ] code‸\n```',
    '«- [ ] one\n- [ ] two»',
  ])
})
describe('a quote', () => {
  turns(toggleQuote, [
    ['‸text', '> ‸text'],
    ['> ‸text', '‸text'],
    ['  > ‸a', '  ‸a'],
    ['a\n‸\nb', 'a\n> ‸\nb'],
    ['- a\n  > ‸q', '- a\n  ‸q'],
    ['- a\n\n  ‸b', '- a\n\n  > ‸b'],
    ['- a\n\n      ‸code', '- a\n\n  >     ‸code'],
    ['«- a\n\n  b»', '> - a\n> \n>   b'],
    ['«- a\n  ```\n  x\n  ```\n- b»', '> - a\n>   ```\n>   x\n>   ```\n> - b'],
    ['1. a\n   1. ‸b', '1. a\n   > 1. ‸b'],
    ['- a\n  «- b\n    c»', '- a\n  > - b\n  >   c'],
    ['- a\n\n  «b\n\n  c»\n- d', '- a\n\n  > b\n  > \n  > c\n- d'],
    ['«- a\n  > b\n- c»', '> - a\n>   > b\n> - c'],
    ['«a\n> b»', '> a\n> b'],
  ])
})
describe('Tab and Shift Tab', () => {
  turns(indentItems, [
    ['1. x\n2. ‸y\n3. z', '1. x\n   1. ‸y\n2. z'],
    ['10. x\n11. ‸y', '10. x\n    1. ‸y'],
    ['1. x\n- ‸y', '1. x\n   - ‸y'],
    ['- x\n- ‸y', '- x\n  - ‸y'],
    ['1. x\n   1. y\n2. ‸z', '1. x\n   1. y\n   2. ‸z'],
    ['> > - x\n> > - ‸y', '> > - x\n> >   - ‸y'],
    ['> 1. a\n> 2. ‸b', '> 1. a\n>    1. ‸b'],
    ['1. a\n2. ‸b\n   - c', '1. a\n   1. ‸b\n      - c'],
    ['- a\n- ‸b\n  - c\n\n    more\n- d', '- a\n  - ‸b\n    - c\n\n      more\n- d'],
    ['1. a\n«2. b\n3. c»', '1. a\n   1. b\n   2. c'],
    ['- a\n- ‸b\n  > said\n  > more\n- c', '- a\n  - ‸b\n    > said\n    > more\n- c'],
    ['- Trip\n\t- Packing\n- ‸Tickets', '- Trip\n\t- Packing\n  - ‸Tickets'],
    ['1. Trip\n2. Plan\n\t1. Book\n3. ‸Pack', '1. Trip\n2. Plan\n\t1. Book\n   2. ‸Pack'],
    ['- Trip\n\t- Packing\n\t- ‸Tickets', '- Trip\n\t- Packing\n\t\t- ‸Tickets'],
    ['‸5. a', '  5. a'],
    ['w‸ords', '  w‸ords'],
    ['```\n1. x\n2. ‸y\n```', '```\n1. x\n  2. ‸y\n```'],
  ])
  turns(outdentItems, [
    ['1. x\n   1. ‸y', '1. x\n2. ‸y'],
    ['- x\n    - ‸y', '- x\n- ‸y'],
    ['- a\n  - ‸b\n    - c\n- d', '- a\n- ‸b\n  - c\n- d'],
    ['> 1. a\n>    1. ‸b', '> 1. a\n> 2. ‸b'],
    ['  wo‸rds', 'wo‸rds'],
    ['- a\n  - b\n    - ‸c\n      > said', '- a\n  - b\n  - ‸c\n    > said'],
    ['- a\n  - b\n  - ‸c\n    > said', '- a\n  - b\n- ‸c\n  > said'],
    ['- Trip\n\t- ‸Packing\n\t\t- [ ] passport\n- Home', '- Trip\n- ‸Packing\n\t- [ ] passport\n- Home'],
  ])
  test('a line quoted 20 deep costs no time', () => {
    const line = (deep: number) => `${'> '.repeat(deep)}x`
    const indented = linearly((deep) => after(`${line(deep)}\n‸${line(deep)}`, indentItems), 20)
    expect(indented.replace('‸', '')).toBe(`${line(20)}\n  ${line(20)}`)
  })
})
describe('a line moved past a table', () => {
  turns(moveLineOver(1), [
    [`a‸b\n\n${TABLE}\n\nc`, `${TABLE}\n\na‸b\n\nc`],
    [`‸a\n${TABLE}`, `${TABLE}\n\n‸a`],
    [`a\n‸b\n\n${TABLE}`, `a\n\n${TABLE}\n\n‸b`],
    ['‸a\nb', 'b\n‸a'],
    [`«a\n»${TABLE}`, `${TABLE}\n\n«a»`],
    ['«> [!note]- a\n> b\n»', '\n«> [!note]- a\n> b»'],
    [`«words\n\n| a» | b |\n| - | - |`, `words\n\n| a | b |\n| - | - |`],
  ])
  turns(moveLineOver(-1), [
    [`b\n\n${TABLE}\n\n‸a`, `b\n\n‸a\n\n${TABLE}`],
    [`${TABLE}\n\n‸a\nb`, `‸a\n\n${TABLE}\n\nb`],
    ['a\n‸b', '‸b\na'],
  ])
})
describe('a block put in goes on lines of its own, round the lines picked', () => {
  turns(insertCodeFence, [
    ['‸', '```‸\n\n```'],
    ['text‸', 'text\n```‸\n\n```'],
    ['one ‸two\nthree', 'one \n```‸\n\n```\ntwo\nthree'],
    ['- «item»\n- two', '- item\n  ```\n  \n  ```\n- two'],
    ['- it‸em', '- item\n  ```\n  \n  ```'],
    ['> «quoted»', '> quoted\n> ```\n> \n> ```'],
    ['# «Title»\nwords', '# Title\n```\n\n```\nwords'],
    ['«- one\n- two»', '```‸\n- one\n- two\n```'],
    ['a «word» b', 'a \n```‸\nword\n```\n b'],
    ['«one\n»two', '```‸\none\n```\ntwo'],
    ['«```\nx\n```»', '````‸\n```\nx\n```\n````'],
  ])
  turns(insertMathBlock, [
    ['‸', '$$\n‸\n$$'],
    ['1. it«em» b', '1. item b\n   $$\n   \n   $$'],
    ['«one\ntwo»\nthree', '$$\none\ntwo‸\n$$\nthree'],
  ])
  turns(insertCallout, [
    ['‸', '> [!NOTE]\n> ‸'],
    ['one ‸two', 'one \n> [!NOTE]\n> ‸\n\ntwo'],
    ['- «item»', '- item\n  > [!NOTE]\n  > ‸'],
    ['«hello» world', '> [!NOTE]\n> hello\n\n world'],
    ['«one\ntwo»\n\nnext', '> [!NOTE]\n> one\n> two\n\nnext'],
  ])
  turns(insertTable(1, 1), [
    ['‸\nnext', `${CELL}\n\nnext`],
    ['above\n‸', `above\n\n${CELL}`],
    ['abc‸\nnext', `abc\n\n${CELL}\n\nnext`],
    ['one ‸two', `one \n\n${CELL}\n\ntwo`],
    ['he «llo» world', `he llo\n\n${CELL}\n\n world`],
    ['«one\ntwo»\nthree', `one\ntwo\n\n${CELL}\n\nthree`],
    ['| «a» |\n| - |', '| a |\n| - |'],
  ])
  turns(insertTable(1, 2), [['‸', '| Column 1 | Column 2 |\n| --- | --- |\n|     |     |']])
  turns(insertHorizontalRule, [
    ['‸', '---\n‸'],
    ['a‸b', 'a\n\n---\nb'],
    ['«words»', 'words\n\n---\n'],
    ['words\n‸', 'words\n\n---\n'],
    ['words\n\n‸', 'words\n\n---\n'],
    ['> on‸e\n> two\n\nb', '> one\n>\n> ---\n> \n> two\n\nb'],
    ['```\nco‸de\nmore\n```\nb', '```\ncode\nmore\n```\n\n---\n\nb'],
    ['$$\na\n‸b\n$$', '$$\na\nb\n$$\n\n---\n'],
    [TABLE.replace('2', '‸2'), `${TABLE}\n\n---\n`],
  ])
  turns(insertAiBlock, [['‸', '```ai\n‸\n```\n']])
  turns(insertToc, [
    ['one ‸two', 'one \n[toc]\ntwo'],
    ['a «word» b', 'a word\n[toc]\n b'],
    ['words\n‸', 'words\n[toc]\n'],
  ])
  test('three hundred thousand lines are fenced by one longer than any inside', () => {
    const lines = Array.from({ length: 300_000 }, (_, at) => (at === 7 ? '````' : 'x')).join('\n')
    expect(after(`«${lines}»`, insertCodeFence)).toBe(`\`\`\`\`\`‸\n${lines}\n\`\`\`\`\``)
  })
})
describe('put in where the caret is', () => {
  turns(insertLink, [
    ['«label»', '[label](‸)'],
    ['x‸', 'x[](‸)'],
    ['«- item»\n', '- [item](‸)\n'],
    ['«# Title\n»next', '# [Title](‸)\nnext'],
    ['the [do‸cs](https://a.co) first', 'the [docs](«https://a.co») first'],
    ['See [[Project ‸plan]] today', 'See [[«Project plan»]] today'],
  ])
  turns(insertComment, [
    ['a «word» b', 'a <!-- word --> b'],
    ['a «<!-- word -->» b', 'a word b'],
    ['a ‸b', 'a <!-- ‸ -->b'],
  ])
  turns(insertFootnote, [
    ['‸', '[^1]\n\n[^1]: ‸'],
    ['- [ ] a\n- [ ] ‸', '- [ ] a\n- [ ] [^1]\n\n[^1]: ‸'],
    ['1. a\n2. ‸', '1. a\n2. [^1]\n\n[^1]: ‸'],
    ['a claim‸\n\n\n', 'a claim[^1]\n\n[^1]: ‸'],
    ['a «claim» here\n', 'a claim[^1] here\n\n[^1]: ‸'],
    ['one[^1] two‸\n\n[^1]: first\n', 'one[^1] two[^2]\n\n[^1]: first\n\n[^2]: ‸'],
  ])
  turns(selectWord, [
    ['one tw‸o three', 'one «two» three'],
    ['one ‸- two', 'one ‸- two'],
  ])
})
describe('the sign that folds a callout', () => {
  turns(setCalloutSign('-'), [
    ['> [!n‸ote] Mind\n> the step.', '> [!n‸ote]- Mind\n> the step.'],
    ['> [!note] Mind\n> the ‸step.', '> [!note]- Mind\n> the ‸step.'],
    ['> [!note]- M‸ind', '> [!note] M‸ind'],
    ['> [!note]+ M‸ind', '> [!note]- M‸ind'],
    ['> [!ti‸p]\n> Below it.', '> [!ti‸p]-\n> Below it.'],
  ])
  refuses(setCalloutSign('-'), ['Plain ‸words.', '> A plain ‸quote'])
  test.each([
    ['> [!n‸ote] Mind', ''],
    ['> [!n‸ote]- Mind', '-'],
    ['> [!n‸ote]+ Mind', '+'],
    ['Plain ‸words.', null],
    ['> A plain ‸quote', null],
  ])('%j has %j', (marked, sign) => {
    expect(calloutSign(noteState(marked))).toBe(sign)
  })
})
describe('closing a fence is for the end of an open one', () => {
  turns(
    closeFence,
    ['', 'py', 'js'].flatMap((language) =>
      ['', 'js'].map((below): [string, string] => [
        `Intro\n\`\`\`${language}‸\nMore words.\n\n\`\`\`${below}\nlet x = 1\n\`\`\`\n`,
        `Intro\n\`\`\`${language}\n‸\n\`\`\`\nMore words.\n\n\`\`\`${below}\nlet x = 1\n\`\`\`\n`,
      ]),
    ),
  )
  refuses(closeFence, ['```‸\ncode\n```', '```\ncode\n```‸', '``‸`', 'just words‸'])
  test.each([
    ['```\ncode\n``‸\n```\n\nwords', '```\ncode\n```‸\n\nwords'],
    ['~~~\n~~‸\n~~~', '~~~\n~~~‸'],
    ['- item\n  ```js\n  code\n  ``‸\n  ```', '- item\n  ```js\n  code\n  ```‸'],
    ['> ```\n> code\n> ``‸\n> ```\n\nwords', '> ```\n> code\n> ```‸\n\nwords'],
    ['```\ncode\n``‸\n``` ^name\n\nwords', '```\ncode\n``` ^name‸\n\nwords'],
    ['```\ncode\n``‸\nmore\n```', '```\ncode\n```‸\nmore\n```'],
    ['````\ncode\n``‸\n````', '````\ncode\n```‸\n````'],
    ['words\n``‸\n```\ncode\n```', 'words\n```‸\n```\ncode\n```'],
    ['```\ncode ``‸\n```', '```\ncode ```‸\n```'],
    ['```\ncode\n```‸\n```\nother\n```', '```\ncode\n````‸\n```\nother\n```'],
  ])('a fence closed by hand in %j is %j, typed plainly or composed', async (marked, wanted) => {
    const mark = marked.includes('~') ? '~' : '`'
    const plain = noteView(marked)
    typed(plain, mark)
    expect(shown(plain.state)).toBe(wanted)
    const composed = noteView(marked)
    composed.dispatch(composed.state.replaceSelection(mark), { userEvent: 'input.type.compose' })
    expect(composed.state.doc.toString()).toBe(marked.replace('‸', mark))
    composed.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { data: mark, bubbles: true }))
    await expect.poll(() => shown(composed.state)).toBe(wanted)
  })
})
