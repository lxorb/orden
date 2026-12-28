// @vitest-environment jsdom
import '@orden/markdown/eager'
import { EditorView } from '@codemirror/view'
import { describe, expect, test, vi } from 'vitest'
import { noteState, noteView, shown } from '../test/notes'
import { inCodeSpan, keepsStraightQuotes, smartReplacement } from './typography'

function type(before: string, character: string): string {
  const line = before + character
  const replacement = smartReplacement(line)
  return replacement ? line.slice(0, line.length - replacement.consumed) + replacement.insert : line
}
const typed = (line: string) => Array.from(line).reduce(type, '')

describe('words typed get the marks a printer sets', () => {
  test.each([
    ['"', '“'],
    ['he said "hello" to', 'he said “hello” to'],
    ['("a', '(“a'],
    ["'hello'", '‘hello’'],
    ["don't", 'don’t'],
    ['He said **"', 'He said **“'],
    ['He said *"', 'He said *“'],
    ['_"', '_“'],
    ['Then ~~"', 'Then ~~“'],
    ['Then =="', 'Then ==“'],
    ['a -- b', 'a – b'],
    ['a --- b', 'a — b'],
    ['a-', 'a-'],
    ['a | b --', 'a | b –'],
    ['wait...', 'wait…'],
    ['wait..', 'wait..'],
    ["$x$ don'", '$x$ don’'],
    ["a \\$ don'", 'a \\$ don’'],
    ["It costs $5 and it'", 'It costs $5 and it’'],
    ["from $5 to $9 isn'", 'from $5 to $9 isn’'],
    ["`$HOME` isn'", '`$HOME` isn’'],
    ['a < b "', 'a < b “'],
    ["a <b and it'", 'a <b and it’'],
    ["[[Bob]] can'", '[[Bob]] can’'],
    ['<!-- x --> a --', '<!-- x --> a –'],
    ['<img src="a.png"> she said "', '<img src="a.png"> she said “'],
    ['[a](https://x.com) she said "', '[a](https://x.com) she said “'],
  ])('%j is written %j', (keys, wanted) => {
    expect(typed(keys)).toBe(wanted)
  })
  test.each([
    '---',
    '--------',
    '  ---',
    '> ---',
    '>> ---',
    '===',
    '| --- | :--',
    '|---',
    'a <!--',
    '<!-- note --',
    "<!-- don'",
    "[[Bob'",
    'see [[Q3 --',
    '[a](https://x.com "Title"',
    '<img src="a.png" width="',
    "$f'",
    "the slope $f'",
  ])('%j, which is Markdown, stays as typed', (keys) => {
    expect(typed(keys)).toBe(keys)
  })
})
test.each([
  ['run `echo ', true],
  ['run `echo` ', false],
  ['    let x = "y"', true],
  ['```js', true],
  ['~~~js', true],
])('%j ends in code: %s', (line, wanted) => {
  expect(inCodeSpan(line, line.length)).toBe(wanted)
})
test.each([
  ['```js\nlet a = ‸\n```', '“', '```js\nlet a = "‸\n```'],
  ['a `b‸`', '’', "a `b'‸`"],
  ['$$\na‸\n$$', '…', '$$\na...‸\n$$'],
  ['---\na: ‸\n---', '„', '---\na: "‸\n---'],
  ['‸', '—', '--‸'],
  ['-‸', '—', '---‸'],
  ['| ‸', '—', '| --‸'],
  ['<!‸', '—', '<!--‸'],
  ['[[Bob‸', '’', '[[Bob’‸'],
  ['```sh\n[[ ‸\n```', '“', '```sh\n[[ "‸\n```'],
  ['he said ‸', '“', 'he said “‸'],
  ['reeds ‸', '—', 'reeds —‸'],
])('a sign an iPhone puts for the keys pressed stays only in prose and names: %s %s', (marked, sign, wanted) => {
  vi.stubGlobal('navigator', { maxTouchPoints: 5, userAgent: 'iPhone' })
  const view = noteView(marked)
  const { head } = view.state.selection.main
  const put = () => view.state.replaceSelection(sign)
  if (!view.state.facet(EditorView.inputHandler).some((takes) => takes(view, head, head, sign, put as never)))
    view.dispatch(put())
  vi.unstubAllGlobals()
  expect(shown(view.state)).toBe(wanted)
})
describe('quotes stay straight where the caret is not in prose', () => {
  test.each([
    ['```js\nconst s = "a‸"\n```\n', true],
    ['```\nwait..‸\n```\n', true],
    ['```js‸\n\n```\n', true],
    ['run `echo "a‸"` after\n', true],
    ['the slope $f‸$ of it\n', true],
    ['$$\nf‸\n$$\n', true],
    ['---\ntitle: "a‸\n---\n\nBody.\n', true],
    ['---\ntitle: ‸', true],
    ['---\ntitle: Plan\ntags: [‸\n\nBody words.\n', true],
    ['see [it](https://x.dev/a‸b "T")\n', true],
    ['see [it](https://x.dev "a‸")\n', true],
    ['text <span class="a‸ ">x</span>\n', true],
    ['- a\n\n      code ‸\n', true],
    ['he said ‸\n', false],
    ['run `echo` and‸ then\n', false],
    ['```js\nlet x = 1\n```\n\nafter‸ it\n', false],
    ['see [it](https://x.dev) and‸ more\n', false],
    ['- a\n  - b\n    - c ‸\n', false],
    ['- a\n  - b\n    wraps ‸\n', false],
    ['```js\nhe said‸ something\n', false],
  ])('%j: %s', (marked, wanted) => {
    const state = noteState(marked)
    expect(keepsStraightQuotes(state, state.selection.main.head)).toBe(wanted)
  })
})
