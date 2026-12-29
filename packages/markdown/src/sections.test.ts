import { describe, expect, test } from 'vitest'
import { renderMarkdown } from './index'
import { headingRows } from './links'
import { headingWords, sectionOf } from './sections'

describe('the words a heading shows, as an outline lists it', () => {
  test('a link, a picture and a reference link show their words, not their address', () => {
    expect(headingWords('3a. [Lateral Raise Machine](https://example.com/a_(b)?x=1 "title")')).toBe(
      '3a. Lateral Raise Machine',
    )
    expect(headingWords('![the logo](logo.png) and [docs][ref] and [here][]')).toBe('the logo and docs and here')
    expect(headingWords('[a [nested] link](u) ends')).toBe('a [nested] link ends')
  })
  test('a footnote mark goes, so the outline shows the words around it', () => {
    expect(headingWords('How it calls[^call]')).toBe('How it calls')
    expect(headingWords('One [^1] and two[^two-b]')).toBe('One and two')
    expect(headingWords('Keep [^ this]')).toBe('Keep [^ this]')
  })
  test('a wiki link shows its alias, or its target when it has none', () => {
    expect(headingWords('See [[Some note#Part|the part]] and [[Other note]]')).toBe('See the part and Other note')
    expect(headingWords('![[picture.png]] [[note#h|]]')).toBe('picture.png note#h')
  })
  test('an autolink shows its address and an html tag goes', () => {
    expect(headingWords('Mail <me@example.com> or <https://orden.so/x> in <b>bold</b><br/><!-- note -->')).toBe(
      'Mail me@example.com or https://orden.so/x in bold',
    )
  })
  test('code loses its backticks and keeps every character inside', () => {
    expect(headingWords('Run `pnpm **test**` and ``a ` b`` and ` x `')).toBe('Run pnpm **test** and a ` b and x')
    expect(headingWords('[`code` link](u)')).toBe('code link')
  })
  test('emphasis, strike and highlight marks go, nested or not', () => {
    expect(headingWords('**bold** __strong__ *it* _em_ ~~gone~~ ==lit==')).toBe('bold strong it em gone lit')
    expect(headingWords('***both*** **_mixed_** *a **b** c* [**linked**](u)')).toBe('both mixed a b c linked')
  })
  test('an underscore or star inside words or sums is a character', () => {
    expect(headingWords('snake_case_name and 2*3 and a * b * c')).toBe('snake_case_name and 2*3 and a * b * c')
    expect(headingWords('file_name_ok _ alone ** loose')).toBe('file_name_ok _ alone ** loose')
  })
  test('an escape shows its character, which is never a mark', () => {
    expect(headingWords('\\*not it\\* and \\[not a link\\](u) and a\\_b')).toBe('*not it* and [not a link](u) and a_b')
    expect(headingWords('plain words')).toBe('plain words')
  })
})
const HEADINGS = [
  ...[
    'a',
    '**Bold** and *it*',
    '_a_ b',
    'a_b_c',
    'a \\* b',
    'a\\_b',
    '***x***',
    '~~old~~ new',
    '==hi== x',
    '==🔴 hi==',
    'H~2~O',
  ],
  ...[
    '`code *x*`',
    '`` a`b ``',
    '$x^2$ y',
    'AT&amp;T',
    'AT&T',
    '<u>u</u> v',
    '<b>a',
    'a #tag b',
    'https://a.b/c',
    '<https://a.b/c>',
    'Array<string> of <T>',
    'x < y > z',
  ],
]
const READ_ONLY_HERE = [
  'See [docs](x.md)',
  'See [[Note|alias]]',
  '![pic](a.png) x',
  '[a][b]',
  'x [^1]',
  '![[pic.png]] y',
]
describe('a heading is found under its words and under what is written (lxorb/orden-issues#3351)', () => {
  test.each([...HEADINGS, ...READ_ONLY_HERE])('%s', (heading) => {
    const text = `# ${heading}\n\nwords\n`
    const written = headingRows(text)[0]?.text ?? ''
    for (const named of [written, headingWords(written)])
      expect(sectionOf(`# other\n\n${text}`, { heading: named, block: null })).toBe(text.trimEnd())
  })
  test.each(HEADINGS)('and a link on a drawn page goes to it: %s', (heading) => {
    const headings: { level: number; text: string; id: string }[] = []
    const options = { toc: true, headings, resolveLink: () => ({ href: '' }) }
    const page = renderMarkdown(`# ${heading}\n\n[[#${heading}]]\n`, options)
    expect(decodeURIComponent(/class="wikilink" href="#([^"]*)"/.exec(page)?.[1] ?? '')).toBe(headings[0]?.id)
  })
  test.each([
    ['==🔴 hi==', 'hi'],
    ['Array<string>', 'arraystring'],
    ['Use <T> here', 'use-t-here'],
    ['x < y > z', 'x-y-z'],
  ])('its address is made of the words the page shows: %s', (heading, id) => {
    expect(renderMarkdown(`# ${heading}\n`, { toc: true })).toContain(`<h1 id="${id}">`)
  })
  test.each(['[', '![a ', '==*a '])('one that nests %j without end is read', (piece) => {
    const page = renderMarkdown(`# ${piece.repeat(20_000)}\n`, { toc: true })
    expect(page).toContain('<h1 id="')
  })
  test('one written as asked comes before one that only says the same', () => {
    expect(sectionOf('# _a_\n\none\n\n# a\n\ntwo', { heading: 'a', block: null })).toBe('# a\n\ntwo')
  })
  test('no two of a page share an address', () => {
    const page = renderMarkdown('# a\n\n# a\n\n# a 1\n\n# a-1\n\n# a\n', { toc: true })
    expect([...page.matchAll(/<h1 id="([^"]*)"/g)].map((one) => one[1])).toEqual(['a', 'a-1', 'a-1-1', 'a-1-2', 'a-2'])
  })
})
