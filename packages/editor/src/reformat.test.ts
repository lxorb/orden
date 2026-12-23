import { EditorState } from '@codemirror/state'
import { describe, expect, test } from 'vitest'
import { ordenMarkdownParser } from './markdown/extensions'
import { reformat, reformatDocument } from './reformat'

test('the caret stays at its words', () => {
  const doc = '* one\n\n\n\n|a|b|\n|-|-|\n\n_two_ three\n'
  let state = EditorState.create({ doc, selection: { anchor: doc.indexOf('three') } })
  reformatDocument({ state, dispatch: (transaction) => (state = transaction.state) })
  expect(state.doc.toString()).toBe(reformat(doc))
  expect(state.sliceDoc(state.selection.main.head)).toBe('three\n')
})

describe('tidying a document', () => {
  test.each([
    ['* one\n* two\n', '- one\n- two\n'],
    ['* one\n  * nested\n', '- one\n  - nested\n'],
    ['_italic_ and __bold__\n', '*italic* and **bold**\n'],
    ['snake_case_name stays\n', 'snake_case_name stays\n'],
    ['## Title ##\n', '## Title\n'],
    ['a\n\n\n\nb\n', 'a\n\nb\n'],
    ['text   \n', 'text\n'],
    ['text\n\n\n', 'text\n'],
    ['text', 'text\n'],
    ['---\n\n_text_\n', '---\n\n*text*\n'],
    ['a | b is not a table\n', 'a | b is not a table\n'],
    ['* * *\n', '* * *\n'],
    ['line one  \nline two\n', 'line one  \nline two\n'],
    ['`x = _a_ + 1`\n', '`x = _a_ + 1`\n'],
    ['* _a_ `_b_` _c_\n', '- *a* `_b_` *c*\n'],
    ['$$\n_a_ + __b__\n$$\n', '$$\n_a_ + __b__\n$$\n'],
    ['_a_ and $_b_$\n', '*a* and $_b_$\n'],
  ])('%j', (input, wanted) => expect(reformat(input)).toEqual(wanted))
  test.each([
    ['|a|bb|\n|-|-|\n|cccc|d|\n', ['| a    | bb  |', '| ---- | --- |', '| cccc | d   |', ''].join('\n')],
    ['```js\nconst  x   =  1\n*  not a list\n```\n', '```js\nconst  x   =  1\n*  not a list\n```\n'],
    ['```md\n~~~\n*  still code\n~~~\n```\n\n* a list\n', '```md\n~~~\n*  still code\n~~~\n```\n\n- a list\n'],
    ['```\n*  still code\n_still code_\n', '```\n*  still code\n_still code_\n'],
    [
      '---\ntitle: _Notes_ on * things\ntags: [a, b]\n---\n\n* a list\n',
      '---\ntitle: _Notes_ on * things\ntags: [a, b]\n---\n\n- a list\n',
    ],
    ['# Title\n\n- one\n- two\n\n*emphasis* here\n', '# Title\n\n- one\n- two\n\n*emphasis* here\n'],
    ['text\n\n    * not a list\n\n\n    _still code_\n', 'text\n\n    * not a list\n\n\n    _still code_\n'],
  ])('%j', (input, wanted) => expect(reformat(input)).toBe(wanted))
  test('leaves an HTML comment as written', () => {
    const source = '<!--\n* keep\n\n\n_x_\n-->\n'
    expect(reformat(source)).toBe(source)
  })
})
describe('code and blocks the parser keeps, wherever they sit', () => {
  test('leaves code in a quote or a callout as written', () => {
    const source = '> [!note]\n> ```py\n> x = __name__ + 1\n> * star\n> ```\n'
    expect(reformat(source)).toBe(source)
  })
  test('leaves code in a nested list item as written, blank lines and all', () => {
    const source = '- a\n  - b\n\n    ```py\n    * star\n    y = _x_ or __dunder__ \n\n\n    z\n    ```\n'
    expect(reformat(source)).toBe(source)
  })
  test.each([
    ['Text\n\n    | a | b |\n    |-|-|\n', 'Text\n\n    | a | b |\n    |-|-|\n'],
    ['- x\n\n  |a|b|\n  |-|-|\n', '- x\n\n  |a|b|\n  |-|-|\n'],
    ['|a|`b`|\n|-|-|\n', '| a   | `b` |\n| --- | --- |\n'],
  ])('%j', (input, wanted) => expect(reformat(input)).toBe(wanted))
  test('a pipe table in a comment, maths or an HTML block stays as written', () => {
    for (const source of ['<!--\n|a|b|\n|-|-|\n-->\n', '$$\n|a|b|\n|-|-|\n$$\n', '<div>\n|a|b|\n|-|-|\n</div>\n']) {
      expect(reformat(source)).toBe(source)
    }
  })
})
describe('what Format document must not touch', () => {
  test.each([
    '[[a _b_ c]]\n',
    '![[a _b_ c]]\n',
    '[[_a_|shown]]\n',
    '[x](_f_.md)\n',
    '[x](__f__.md)\n',
    '[x](a.md "a _t_ b")\n',
    '[x][a _ref_ b]\n',
    '![x](_p_.png)\n',
    '[x][_ref_]\n',
    '[ref]: _u_\n',
    '[ref]: u "a _t_ b"\n',
    '<http://x/_a_>\n',
  ])('the target of %j', (source) => {
    expect(reformat(source)).toBe(source)
  })
  test.each([
    ['_a_ [[b]] _c_\n', '*a* [[b]] *c*\n'],
    ['[ _x_ ](a.md)\n', '[ *x* ](a.md)\n'],
    ['---\n\n_a_\n', '---\n\n*a*\n'],
  ])('%j', (input, wanted) => expect(reformat(input)).toEqual(wanted))
  test.each([
    '---\nPriorität: _hoch_\nlist:\n  * a\n---\n',
    '---\ndue date: a_b_ _c_\nx: * y\n---\n',
    '---\nSize (cm): _3_\n---\n',
    '---\n日期: _x_\n---\n',
    '---\n# a comment\nk: _v_\n---\n',
    '---\n"k": _v_\n---\n',
    '\uFEFF---\nk: _v_\n---\n',
  ])('front matter %j, whatever its first key is', (source) => {
    expect(reformat(source)).toBe(source)
  })
})
describe('bullets that mean something', () => {
  test.each([
    ['+ x\n+ y\n', '+ x\n+ y\n'],
    ['- a\n* b\n', '- a\n* b\n'],
    ['* a\n- b\n', '* a\n- b\n'],
    ['* a\n\n- b\n', '* a\n\n- b\n'],
    ['- a\n  * b\n  + c\n', '- a\n  * b\n  + c\n'],
    ['* a\n* b\n\nwords\n\n* c\n', '- a\n- b\n\nwords\n\n- c\n'],
  ])('%j', (input, wanted) => expect(reformat(input)).toEqual(wanted))
})
describe('what the parser calls front matter', () => {
  const kids = (source: string) => {
    const names: string[] = []
    for (let node = ordenMarkdownParser.parse(source).topNode.firstChild; node; node = node.nextSibling)
      names.push(node.name)
    return names
  }
  test.each(['---\nPriorität: hoch\n---\nb\n', '---\ndue date: x\n---\nb\n', '---\nk: v\n---\nb\n'])(
    '%j is the same block the readers of a note take',
    (source) => {
      expect(kids(source)[0]).toBe('FrontMatter')
      expect(kids(source)).not.toContain('SetextHeading2')
    },
  )
  test('a leading rule nothing closes is a rule', () => {
    expect(kids('---\n\nwords\n')[0]).toBe('HorizontalRule')
    expect(kids('---\nk: v\n')[0]).not.toBe('FrontMatter')
  })
})
describe('words that open a note under a rule', () => {
  const kids = (source: string) => {
    const names: string[] = []
    for (let node = ordenMarkdownParser.parse(source).topNode.firstChild; node; node = node.nextSibling)
      names.push(node.name)
    return names
  }
  test.each([
    '---\n\nMy essay intro.\n\n---\n\nSecond part.\n',
    '---\n# Part one\n\n- a\n\n---\n\n# Part two\n',
    '---\nMy essay intro.\n\n---\n\nSecond part.\n',
    '---\n# Heading\n---\nwords\n',
    '---\n- item: one\n---\n',
    '---\nHere is what I think about it: quite a lot.\n---\n',
  ])('%j stay on the page', (source) => {
    expect(kids(source)[0]).not.toBe('FrontMatter')
  })
  test.each([
    '---\n---\nb\n',
    '---\nPriorität: hoch\n---\n',
    '---\ndue date: x\n---\n',
    '---\nSize (cm): 3\n---\n',
    '---\n日期: x\n---\n',
    '---\n# a comment\nk: v\n---\n',
    '---\n"k": v\n---\n',
    '---\nk:\n---\n',
    '---\na.b$c-d: v\n---\n',
  ])('%j is front matter', (source) => {
    expect(kids(source)[0]).toBe('FrontMatter')
  })
  test.each([
    ['---\n\n_a_\n\n---\n\nb\n', '---\n\n*a*\n\n---\n\nb\n'],
    ['---\nPriorität: _a_\n---\n', '---\nPriorität: _a_\n---\n'],
  ])('%j', (input, wanted) => expect(reformat(input)).toEqual(wanted))
})
describe('tidying a very long document', { timeout: 30_000 }, () => {
  test('keeps a table of more rows than a call can take as arguments', () => {
    const rows = Array.from({ length: 200_000 }, (_, at) => `| ${at} |`).join('\n')
    const tidied = reformat(`---\ntitle: Long\n---\n\n| n |\n| - |\n${rows}\n`)
    expect(tidied).toContain('| 199999 |')
    expect(tidied.startsWith('---\ntitle: Long\n---')).toBe(true)
  })
})
describe('a block right under a table', () => {
  test('stays the block it is, with a pipe in it or not', () => {
    const table = '| a   | b   |\n| --- | --- |\n| 1   | 2   |'
    expect(reformat(`${table}\n- item | x\n`)).toBe(`${table}\n- item | x\n`)
    expect(reformat(`${table}\n# Total | 5\n`)).toBe(`${table}\n# Total | 5\n`)
    expect(reformat(`${table}\n> q | r\n`)).toBe(`${table}\n> q | r\n`)
  })
})
