// @vitest-environment jsdom
import { trustsMarkup } from '../markup'
import '@orden/markdown/eager'
import { describe, expect, test } from 'vitest'
import { noteState } from '../../test/notes'
import type { StateOptions } from '../editor'
import { buildBlockDecorations } from './blocks'
import { buildDecorations } from './decorate'
import { MathWidget } from './render'
import { FenceHeaderWidget } from './widgets'

const PARK = '\n\nx'
interface Spec {
  class?: string
  widget?: unknown
  attributes?: Record<string, string>
}
interface Span {
  from: number
  to: number
}
const noteOf = (marked: string, options: StateOptions = {}) =>
  noteState(/[‸«]/u.test(marked) ? marked : `${marked}${PARK}‸`, options)
function specs(marked: string) {
  const state = noteOf(marked)
  const found: { text: string; line: number; whole: boolean; spec: Spec }[] = []
  buildDecorations(state).decorations.between(0, state.doc.length, (from, to, value) => {
    const spec = value.spec as Spec
    const whole = from === to && !spec.widget
    found.push({ text: state.sliceDoc(from, to), line: state.doc.lineAt(from).number, whole, spec })
  })
  return found
}
const marks = (marked: string, look: string) =>
  specs(marked).flatMap(({ text, spec }) => (spec.class === look ? [text] : []))
const byLine = <T>(marked: string, pick: (spec: Spec) => T | undefined): Record<number, T> =>
  Object.fromEntries(
    specs(marked).flatMap(({ whole, line, spec }) => {
      const picked = whole ? pick(spec) : undefined
      return picked === undefined ? [] : [[line, picked]]
    }),
  )
const looks = (marked: string, only: RegExp) =>
  byLine(marked, (spec) => {
    const worn = (spec.class ?? '').split(' ').filter((one) => only.test(one))
    return worn.length ? worn.join(' ') : undefined
  })
function boxed(marked: string, options: StateOptions = {}): string {
  const state = noteOf(marked, options)
  const spans: Span[] = []
  for (const set of [buildDecorations(state).atomic, buildBlockDecorations(state)])
    set.between(0, state.doc.length, (from, to) => {
      if (to > from) spans.push({ from, to })
    })
  let at = 0
  let out = ''
  for (const { from, to } of spans.sort((one, other) => one.from - other.from)) {
    expect(from).toBeGreaterThanOrEqual(at)
    out = from === at && out.endsWith('⟧') ? out.slice(0, -1) : `${out}${state.sliceDoc(at, from)}⟦`
    out += `${state.sliceDoc(from, to)}⟧`
    at = to
  }
  const text = out + state.sliceDoc(at)
  return text.endsWith(PARK) && !/[‸«]/u.test(marked) ? text.slice(0, -PARK.length) : text
}
const plain = (row: string) => row.replace(/[⟦⟧]/gu, '')
const TAG = '<iframe src="https://field.example.test/plan"></iframe>'
const SCRIPT = '<div id="here"></div>\n<script>document.body.textContent = 1</script>'

describe('what is hidden or drawn over, in ⟦⟧, while the caret is elsewhere', () => {
  test.each([
    '⟦# ⟧Title',
    '⟦###### ⟧Six',
    '####### Seven',
    'a ⟦**⟧bold⟦**⟧ b',
    '⟦_⟧i⟦_⟧ ⟦~~⟧s⟦~~⟧ H⟦~⟧2⟦~⟧O X⟦^⟧2⟦^⟧',
    'a ⟦==⟧marked⟦==⟧ b',
    'a ⟦<u>⟧under ⟦<u>⟧lined⟦</u></u>⟧ b',
    'a <u>open b',
    'a <b>bold</b> b',
    'text <span>plain</span> more',
    'see ⟦[⟧docs⟦](https://x.dev⟧ ⟦"t")⟧ now',
    'see ⟦<⟧https://angle.dev⟦>⟧ now',
    'go to https://bare.dev/p?q=1 now',
    'He said [sic] it, see [1] and [TODO].',
    'see ⟦[⟧text⟦][ref]⟧ and ⟦[⟧ref⟦]⟧ here\n\n[ref]⟦:⟧ https://x.com',
    'text⟦[^⟧1⟦]⟧ more',
    'run ⟦`⟧npm i⟦`⟧ first',
    '⟦```js⟧\nlet x\n⟦```⟧',
    '```\n⟦# ⟧Title\n\n⟦**⟧bold⟦**⟧',
    'a ⟦\\⟧* b',
    'a ⟦\\⟧< b',
    'a ⟦\\⟧[x] b',
    'a \\ b',
    '⟦`⟧a \\* b⟦`⟧',
    '⟦> ⟧quoted',
    'a\n\n⟦---⟧',
    '⟦-⟧ one\n⟦-⟧ two',
    '⟦- [x] ⟧done',
    '⟦| a |\n| - |\n| 1 |⟧',
    '⟦![alt](pic.png)⟧',
    '⟦![](https://example.test/a.png)⟧',
    '⟦![](https://youtu.be/dQw4w9WgXcQ)⟧',
    'text ⟦<img src="pic.png" alt="a" style="zoom:60%" />⟧ more',
    'a\n\n⟦<div style="page-break-after: always;"></div>⟧\n\nb',
    `⟦${TAG}⟧`,
    `See ⟦${TAG}⟧ here.`,
    '<iframe src="javascript:alert(1)"></iframe>',
    '<iframe></iframe>',
    'mass ⟦$E=mc^2$⟧ here',
    '⟦$$\nE = mc^2\n$$⟧',
    '⟦$$E = mc^2$$⟧',
    '⟦```mermaid\ngraph TD;\nA-->B;\n```⟧',
    '⟦```flow\nst=>start: Go\n```⟧',
    '⟦```chart\nseries:\n  - data: [1, 2]\n```⟧',
    'ship it ⟦:rocket:⟧ now',
    'a :not_an_emoji_name: b',
    '⟦> [!NOTE]⟧\n⟦> ⟧careful',
    '⟦> [!warning]-⟧ Shut\n⟦> ⟧behind it',
    '⟦> [!warning]+⟧ Open\n⟦> ⟧in front',
    '⟦<!-- a note -->⟧',
    'words ⟦<!-- aside -->⟧ more',
    '⟦%% a note %%⟧',
    'words ⟦%% aside %%⟧ more',
    'a 50%% b',
    '%%\nmulti\nline\n%%',
    '<!--\nmulti\nline\n-->',
    'a <!-- c\nd --> b',
    'a %%c\nd%% b',
    '---\ntitle: Hi\n---\n\nbody',
    'Term\n⟦:⟧ a meaning',
    '⟦*[⟧HTML⟦]:⟧ Markup',
    'Note: prose',
    SCRIPT,
  ])('%j', (row) => expect(boxed(plain(row))).toBe(row))
})
describe('what the caret is in shows as it is written', () => {
  test.each([
    '# Ti‸tle\n\nbody',
    'a **bo‸ld** b',
    'see [do‸cs](https://x.dev) now',
    'a <u>under‸ lined</u> b',
    'a \\‸* b',
    '`‸``js\nlet x\n```\n',
    '```js\nlet‸ x\n```\n',
    '```js\nlet x\n`‸``\n',
    '| a |\n| -‸ |\n| 1 |',
    '![a‸lt](pic.png)',
    '![](h‸ttps://youtu.be/dQw4w9WgXcQ)',
    `${TAG.slice(0, 10)}‸${TAG.slice(10)}`,
    `See ${TAG.slice(0, 10)}‸${TAG.slice(10)} here.`,
    `See ${TAG.slice(0, -4)}‸${TAG.slice(-4)} here.`,
    'mass $E=‸mc^2$ here',
    'so $$x‸^2$$ here',
    '```mermaid\ngra‸ph TD;\n```',
    'ship :ro‸cket: now',
    '%% a ‸note %%\n\nbody',
    '<!-- a‸ note -->\n\nbody',
    '---\nti‸tle: Hi\n---\n\nbody',
    'Term\n: a mea‸ning',
  ])('%j', (marked) => expect(boxed(marked)).toBe(marked.replace('‸', '')))
  test.each([
    ['**o‸ne** and **two**', '**one** and ⟦**⟧two⟦**⟧'],
    ['```js\na‸\n```\n\n```py\nb\n```\n', '```js\na\n```\n\n⟦```py⟧\nb\n⟦```⟧\n'],
    ['‸![alt](pic.png)', '⟦![alt](pic.png)⟧'],
    ['![alt](pic.png)‸', '⟦![alt](pic.png)⟧'],
    ['«![alt](pic.png)»', '⟦![alt](pic.png)⟧'],
  ])('and no more than that: %j', (marked, wanted) => expect(boxed(marked)).toBe(wanted))
  test('its marks faint', () => {
    expect(marks('# T‸itle', 'md-meta')).toEqual(['# '])
    expect(marks('![a‸lt](pic.png)', 'md-meta')).toEqual(['![', ']', '(', 'pic.png', ')'])
    for (const doc of ['%%\nmulti\nline\n%%', 'a <!-- c\nd --> b']) expect(marks(doc, 'md-meta')).not.toEqual([])
  })
})
test('nothing is replaced across a line break, whatever was written', () => {
  const across = [
    '<img\n  src="a.png">',
    '<iframe\nsrc="https://a.co">',
    '![a\nb](a.png)',
    'x <span\nclass="a">y</span>',
  ]
  for (const doc of across)
    for (const trustedMarkup of [false, true]) {
      const state = noteOf(doc, { trustedMarkup })
      expect(trustsMarkup(state)).toBe(trustedMarkup)
      buildDecorations(state).decorations.between(0, state.doc.length, (from, to, { spec }) => {
        if ((spec as Spec).class === undefined && from < to) expect(state.sliceDoc(from, to)).not.toContain('\n')
      })
    }
})
describe('a block of HTML with a script, in a note whose HTML is trusted', () => {
  test.each([
    `⟦${SCRIPT}⟧`,
    '⟦<div>\n<script>\nlet a = 1\n</script>\n</div>⟧',
    '<div class="card">\n  <p>Wind.</p>\n</div>',
  ])('%j', (row) => expect(boxed(plain(row), { trustedMarkup: true })).toBe(row))
  test('is source while the caret is in it', () => {
    expect(boxed(SCRIPT.replace('id', '‸id'), { trustedMarkup: true })).toBe(SCRIPT)
  })
})
describe('the look of a line', () => {
  test.each<[string, Record<number, string>]>([
    ['# One\n\n### Three\n\n###### Six', { 1: 'orden-h1', 3: 'orden-h3', 5: 'orden-h6' }],
    ['Title\n=====\n\nTitle\n-\n\nTitle\n- item\n\n####### Seven', {}],
    ['```\n# Title\n\n**bold**', { 2: 'orden-h1' }],
    ['```\n# Title\n```', { 1: 'orden-code', 2: 'orden-code', 3: 'orden-code' }],
  ])('%j', (doc, wanted) => expect(looks(doc, /^orden-(?:h\d|code)$/)).toEqual(wanted))
  test('words underlined or in code are marked as such', () => {
    expect(marks('<u>a <u>b</u> c</u> and <u>open', 'orden-underline')).toEqual(['a <u>b</u> c', 'b'])
    expect(marks('run `npm test`\n\n```\nnpm test\n```', 'orden-inline-code')).toEqual(['`npm test`'])
  })
  const numbers = (doc: string) => Object.values(byLine(doc, ({ attributes }) => attributes?.['data-code-number']))
  test.each([
    ['```js\nlet a = 1\nlet b = 2\n```', ['1', '2']],
    ['text\n\n    a\n    b\n    c', ['1', '2', '3']],
    ['```\na\n\nb\n```', ['1', '2', '3']],
    ['words\n\n```\na\nb\n```\n\nmore\n\n```\nc\n```', ['1', '2', '1']],
    ['```mermaid\ngraph TD\nA-->B\n```', []],
  ])('the code of %j is numbered %j', (doc, wanted) => expect(numbers(doc)).toEqual(wanted))
  test('the column of numbers is as wide as the block needs', () => {
    const digits = (lines: number) =>
      new Set(Object.values(byLine(`\`\`\`\n${'a\n'.repeat(lines)}\`\`\``, ({ attributes }) => attributes?.style)))
    expect([...digits(9), ...digits(10)]).toEqual(['--code-digits:1', '--code-digits:2'])
  })
})
describe('a callout', () => {
  test.each<[string, Record<number, string>]>([
    [
      '> [!proof]- Beweis (nicht auf den Slides)\n> Let $t$ be real:\n> - a list\n> - inside',
      {
        1: 'orden-callout orden-box-head orden-box-foldable',
        2: 'orden-callout',
        3: 'orden-callout',
        4: 'orden-callout orden-box-foot',
      },
    ],
    [
      '> [!tldr] Plain\n> body',
      {
        1: 'orden-callout orden-callout-abstract orden-box-head',
        2: 'orden-callout orden-callout-abstract orden-box-foot',
      },
    ],
    ['> [!tip]+', { 1: 'orden-callout orden-callout-tip orden-box-head orden-box-foldable orden-box-foot' }],
    ['> just a quote', {}],
    ['> a quote on [!note] boxes', {}],
  ])('is one box, a head and a foot: %j', (doc, wanted) => expect(looks(doc, /^orden-(?:callout|box)/)).toEqual(wanted))
  test('names its type as it is written', () => {
    const typed = (doc: string) => Object.values(byLine(doc, ({ attributes }) => attributes?.['data-callout']))
    expect([...typed('> [!recipe]\n> flour'), ...typed('> [!TLDR]')]).toEqual(['recipe', 'recipe', 'tldr'])
  })
  test('inside a callout wears its own look on its own lines, and ends the box around it where both end', () => {
    const NESTED = '> [!warning] Outer\n> words\n> > [!tip] Inner\n> > inner words'
    const inner = {
      1: 'orden-callout-warning orden-box-head',
      2: 'orden-callout-warning',
      3: 'orden-box-inner orden-callout-tip orden-box-head',
    }
    const only = /^orden-callout-|^orden-box-(?:head|inner|close)/
    expect(looks(NESTED, only)).toEqual({ ...inner, 4: 'orden-box-inner orden-callout-tip orden-box-close' })
    expect(looks(`${NESTED}\n>\n> after`, only)).toEqual({
      ...inner,
      4: 'orden-box-inner orden-callout-tip',
      5: 'orden-callout-warning',
      6: 'orden-callout-warning',
    })
    const outer = '--callout-outer:var(--callout-warning)'
    expect(byLine(NESTED, ({ attributes }) => attributes?.style)).toEqual({ 3: outer, 4: outer })
    expect(byLine('> [!proof] Outer\n> > [!tip] Inner', ({ attributes }) => attributes?.style)).toEqual({})
  })
  test.each<[string, Record<number, string>]>([
    ['> [!note] ملاحظة\n> نص عربي', { 1: 'rtl', 2: 'rtl' }],
    ['> [!note]\n> שלום', { 1: 'rtl', 2: 'rtl' }],
    ['> [!note] Beweis\n> text', { 1: 'ltr', 2: 'ltr' }],
    ['> [!note] ملاحظة\n> > [!tip] Inner\n> > words', { 1: 'rtl', 2: 'ltr', 3: 'ltr' }],
  ])('runs the way its words do: %j', (doc, wanted) =>
    expect(byLine(doc, ({ attributes }) => attributes?.dir)).toEqual(wanted),
  )
})
test.each(['', '> ', '> [!proof] Beweis\n> ', '- ', '1. '])(
  '$$…$$ inside a line is display maths after %j, and $…$ beside it inline',
  (lead) => {
    const formulas = specs(`${lead}Let $t$ be real, then $$t^2$$ holds.`).flatMap(({ text, spec: { widget } }) =>
      widget instanceof MathWidget ? [[text, widget.eq(new MathWidget(widget.tex, true))]] : [],
    )
    expect(formulas).toEqual([
      ['$t$', false],
      ['$$t^2$$', true],
    ])
  },
)
describe('the header of a fence', () => {
  const headers = (doc: string) =>
    specs(doc).flatMap(({ spec: { widget } }) => (widget instanceof FenceHeaderWidget ? [widget] : []))
  test('reads none of the code it sits on', () => {
    const body = 'const x = 1 // padding to make this line long enough to matter\n'.repeat(16)
    const state = noteOf(`\`\`\`js\n${body}\`\`\`\n\n`.repeat(10))
    const real = state.doc.sliceString.bind(state.doc)
    let read = 0
    Object.defineProperty(state.doc, 'sliceString', {
      value: (from: number, to = state.doc.length, between?: string) => {
        read += to - from
        return real(from, to, between)
      },
    })
    buildDecorations(state)
    expect(read).toBeLessThan(body.length)
  })
  test('stays as it was while the code is typed in, and is drawn again for other words of its own', () => {
    const [one, typed, renamed] = [
      '```js\nlet a = 1\n```',
      '```js\nlet a = 12\n```',
      '```ts setup\nlet a = 1\n```',
    ].flatMap(headers)
    expect(one && typed && one.eq(typed)).toBe(true)
    expect(one && renamed && one.eq(renamed)).toBe(false)
  })
})
