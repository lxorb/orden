// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import '@orden/markdown/eager'
import { cellRenderer, renderMarkdown } from '@orden/markdown'
import type { Wikilink } from '@orden/markdown'
import { tableCell } from '../../test/cells'

const shared = {
  tagHref: (tag: string) => `#${tag}`,
  resolveLink: (link: Wikilink) => (link.target === 'Gone' ? null : { href: `${link.target}.md` }),
}
const SYNTAX = [
  'just words',
  '**bold *and* both** ~~gone~~ ==kept== =={red}kept==',
  'H~2~O x^2^ <sup>a</sup>',
  '`a \\| b` and \\* and \\| end',
  '[[Note]] and [[Note\\|alias]] and [[Note#Part]] and [[Gone]]',
  '[w](Note.md) and [p](#part) and [t](Note.md "title")',
  '![[Note]]',
  '![[Note#Part\\|said]]',
  '![[song.mp3]] ![[film.mp4\\|300]]',
  '![[paper.pdf]]',
  '![[x.png\\|200]] ![a cat](x.png)',
  '![](https://youtu.be/dQw4w9WgXcQ)',
  '![clip](https://www.youtube.com/watch?v=dQw4w9WgXcQ)',
  '<iframe src="https://example.com/a"></iframe>',
  '#tag and #a/b, (#c) and no#tag',
  'words[^1] and [^long-one]',
  'a %%hidden%% b <!-- gone --> c',
  '%%all of it%%',
  '<u>under</u> <kbd>Ctrl</kbd> <span style="color: red">red</span> a<br>b',
  'AT&amp;T &lt;b&gt; &copy; &#39; a & b',
  ':smile: and 10:30',
  '$x$ and $$\\|a\\|$$',
  'https://x.test and www.example.com and a@b.test and <https://y.test>',
  '[a][ref] and [ref] and [WIP]',
  'the HTML way',
  '<script>alert(1)</script>',
  '<img src="x.png" onerror="alert(1)">',
  '<b onclick="alert(1)">x</b>',
  '<a href="javascript:alert(1)">x</a> [y](javascript:alert(1)) [z](java&#115;cript:alert(1))',
  '<svg onload="alert(1)"><use href="data:x"/></svg>',
]
const DEFINED = '\n[ref]: https://ref.test\n\n*[HTML]: Markup\n'
const defined = {
  links: new Map([['ref', { href: 'https://ref.test' }]]),
  abbreviations: new Map([['HTML', 'Markup']]),
}
function readAs(source: string, escapeHtml: boolean): string | undefined {
  const page = document.createElement('template')
  page.innerHTML = renderMarkdown(`| a |\n| - |\n| ${source} |\n${DEFINED}`, { ...shared, escapeHtml })
  return page.content.querySelector('td')?.innerHTML
}
function drawnAs(source: string, escapeHtml: boolean): string {
  const cell = document.createElement('template')
  cell.innerHTML = cellRenderer({ ...shared, escapeHtml })(source, defined).replace(/<!--\d+ \d+-->/g, '')
  return cell.innerHTML
}
describe.each([
  ['a note of one’s own', false],
  ['a note of someone else', true],
])('%s', (_, escapeHtml) => {
  test.each(SYNTAX)('draws %j in a cell as the reading view does', (source) => {
    expect(drawnAs(source, escapeHtml)).toBe(readAs(source, escapeHtml))
  })
})
describe('what a cell draws never acts by itself', () => {
  const acts = (cell: HTMLElement) => [
    cell.querySelectorAll('script, iframe, object, embed').length,
    [...cell.querySelectorAll('a')].filter((one) => /script:/i.test(one.getAttribute('href') ?? '')).length,
  ]
  test.each([
    '<script>window.hurt = 1</script>',
    '<iframe src="https://example.com/a"></iframe>',
    '<iframe srcdoc="<script>parent.hurt = 1</script>"></iframe>',
    '<a href="javascript:window.hurt = 1">x</a>',
    '[x](javascript:alert(1))',
    '[x](java&#115;cript:alert(1))',
    '<a href="java&Tab;script:alert(1)">x</a>',
    '<object data="x"></object><embed src="x">',
  ])('%s', (source) => {
    for (const trustedMarkup of [true, false]) expect(acts(tableCell(source, { trustedMarkup }))).toEqual([0, 0])
  })
  test.each(['<img src="x.png" onerror="alert(1)">', '<b onclick="alert(1)">x</b>'])(
    'a handler in a note of someone else is words: %s',
    (source) => expect(tableCell(source).textContent).toBe(source),
  )
  test('a handler on a picture of one’s own note is dropped with its tag', () => {
    const cell = tableCell('<img src="x.png" onerror="alert(1)">', { trustedMarkup: true })
    expect(cell.querySelector('.orden-cell-picture')).not.toBeNull()
    expect(cell.querySelector('[onerror]')).toBeNull()
  })
})
