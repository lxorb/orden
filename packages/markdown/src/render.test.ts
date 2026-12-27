import { describe, expect, test } from 'vitest'
import { growth, GROWS_AT_MOST } from '../../../scripts/growth'
import './eager'
import { noteWithoutComments, withoutComments } from './comments'
import { codeBlocks, documentTitle, renderMarkdown, type RenderOptions } from './index'

const published: RenderOptions = { escapeHtml: true }
const anchors: RenderOptions = { blockAnchors: true }
const anchored = (source: string) => renderMarkdown(source, anchors)
type Row = [source: string, has: string[], lacks?: string[], options?: RenderOptions]
const draws = (rows: Row[]) =>
  test.each(rows)('%j', (source, has, lacks = [], options) => {
    const html = renderMarkdown(source, options)
    for (const part of has) expect(html).toContain(part)
    for (const part of lacks) expect(html).not.toContain(part)
    expect(renderMarkdown(source.replace(/\r?\n/g, '\r\n'), options)).toBe(html)
  })
const TABLE = '| a | b |\n| - | - |\n| 1 | 2 |'

describe('a note drawn', () => {
  draws([
    ['---\ntitle: Hi\n---\n\nBody.\n', ['Body.'], ['title: Hi']],
    ['---\nstatus: done\n\n# Plan\n', ['status: done', '<h1>Plan</h1>']],
    ['one\ntwo\nthree\n', ['<p>one<br>two<br>three</p>']],
    ['one\ntwo', ['one<br>two'], [], published],
    ['one\n\ntwo', ['<p>one</p>\n<p>two</p>']],
    ['one  \ntwo', ['one<br>two']],
    ['one\\\ntwo', ['one<br>two']],
    ['```\none\ntwo\n```\n', ['one\ntwo'], ['<br>']],
    [
      '# H\n\n**b** *i* `c` ~~gone~~ a \\*escape\\*',
      ['<h1>H</h1>', '<strong>b</strong>', '<em>i</em>', '<code>c</code>', '<del>gone</del>', '*escape*'],
    ],
    ['1. first\n2. second\n\n    code\n\n---\n', ['<ol>\n<li><p>first</p>', '<hr>']],
    ['> > a', ['<blockquote>\n<blockquote>']],
    [TABLE, ['<div class="reading-table"><table>', '<td>1</td>']],
    [`- item\n\n  ${TABLE.replaceAll('\n', '\n  ')}`, ['<div class="reading-table"><table>'], [], { toc: true }],
    [
      '- [x] done\n- [ ] open\n- plain',
      [
        '<li class="task-list-item is-done"><input checked=""',
        '<li class="task-list-item"><input disabled=""',
        '<li>plain</li>',
      ],
    ],
    [
      'See <https://a.dev> or https://b.dev or [here](https://c.dev).',
      [
        '<a class="url" href="https://a.dev">https://a.dev</a>',
        '<a class="url" href="https://b.dev">https://b.dev</a>',
        '<a href="https://c.dev">here</a>',
      ],
    ],
    ['![\\|100x200](a.png)', ['<img src="a.png" alt="" width="100" height="200">']],
    ['![a cat|300](a.png)', ['<img src="a.png" alt="a cat" width="300">']],
    ['![a|b](a.png)', ['alt="a|b"']],
  ])
  test('its title is its first heading, or nothing', () => {
    expect(documentTitle('---\na: b\n---\n\n# Real title\n\ntext')).toBe('Real title')
    expect(documentTitle('```sh\n# install\n```\n\n# Real title ## ^id\n')).toBe('Real title')
    expect(documentTitle('just text\n\n## Part\n')).toBeNull()
  })
  test.each([
    ['one\ntwo\n| - | - |', '<p>one<br>two<br>| - | - |</p>'],
    ['a\nb\n---', '<p>a<br>b</p><hr>'],
    ['> # h\na', '<blockquote><h1>h</h1></blockquote><p>a</p>'],
    ['- a\n# h', '<ul><li>a</li></ul><h1>h</h1>'],
    ['a\n$$', '<p>a<br>$$</p>'],
    ['```\n*a*', '<p>```<br><em>a</em></p>'],
    ['<img src="a.png">\n# h', '<p><img src="a.png"></p><h1>h</h1>'],
    ['a\nt\n: d', '<dl><dt>a<br>t</dt><dd>d</dd></dl>'],
  ])('%j holds the blocks the editor shows', (source, html) => {
    expect(renderMarkdown(source).replace(/\n/g, '')).toBe(html)
  })
  test('a line indented as code ends a table, and spaces may follow the rule', () => {
    const html = renderMarkdown('| a | b |\n| - | - |  \n| 1 | 2 |\n    c')
    expect(html).toMatch(/<td>2<\/td>[^]*<\/table>[^]*<pre><code>c/)
  })
  test.each([
    ['text\n-', '<p>text<br>-</p>\n'],
    ['text\n=', '<p>text<br>=</p>\n'],
    ['text\n- item', '<p>text</p>\n<ul>\n<li>item</li>\n</ul>\n'],
    ['text\n---', '<p>text</p>\n<hr>\n'],
    ['One\n===', '<p>One<br>===</p>\n'],
    ['> text\n> ---', '<blockquote>\n<p>text</p>\n<hr>\n</blockquote>\n'],
  ])('%j is never a heading', (source, html) => {
    expect(renderMarkdown(source)).toBe(html)
  })
  test.each([
    ['> ', 20000, 'blockquote'],
    ['- ', 5000, 'li'],
  ])(
    '%j %i times is still drawn, 100 deep',
    (mark, times, tag) => {
      const html = renderMarkdown(`${mark.repeat(times)}the words <b>`)
      expect(html).toContain('the words')
      expect(html.split(`<${tag}>`)).toHaveLength(101)
    },
    30000,
  )
})
describe('a markdown link that names a note', () => {
  const resolveNoteHref = (target: string) => (target.toLowerCase().endsWith('two.md') ? '/public/two' : null)
  draws([
    ['[the other](../Public/Two.md)', ['<a href="../Public/Two.md">the other</a>']],
    ['[there](../Public/Two.md#part)', ['<a href="/public/two#part">there</a>'], [], { resolveNoteHref }],
    ['[a draft](../Drafts/Three.md)', ['a draft'], ['href'], { resolveNoteHref }],
    ['[out](https://example.org/a.md)', ['href="https://example.org/a.md"'], [], { resolveNoteHref }],
    ['[up](/already/there) [it](#here)', ['href="/already/there"', 'href="#here"'], [], { resolveNoteHref }],
  ])
})
describe('headings and the table of contents', () => {
  const SOURCE = '# Title\n\n[toc]\n\n## Two words\n\n### Deeper, *with* `code`\n\n## Two words\n\nText'
  const toc = { toc: true }
  draws([
    [SOURCE, ['<h1>Title</h1>', '<p>[toc]</p>']],
    [
      SOURCE,
      [
        '<h1 id="title">Title</h1>',
        '<h2 id="two-words">Two words</h2>',
        '<h2 id="two-words-1">Two words</h2>',
        '<h3 id="deeper-with-code">Deeper, <em>with</em> <code>code</code></h3>',
        '<nav class="toc">',
        '<a href="#title">Title</a>',
        '<a href="#deeper-with-code">Deeper, with code</a>',
      ],
      ['[toc]'],
      toc,
    ],
    ['# A\n\n[TOC]\n', ['<nav class="toc">'], [], toc],
    ['see [toc] here', ['see [toc] here'], [], toc],
    ['[toc]\n\ntext', ['text'], ['<nav'], toc],
    [
      "# Costs $& prices\n\n[toc]\n\n## Before $' after\n\nText",
      ['<a href="#costs-prices">Costs $&amp; prices</a>', '<a href="#before-after">Before $&#39; after</a>'],
      [],
      toc,
    ],
  ])
})
describe('a note embedded in another', () => {
  test('is drawn as it is written, dollars and all', () => {
    const html = renderMarkdown('Before\n\n![[Note]]\n\nAfter', { resolveEmbed: () => "cost $` and $' here\n" })
    expect(html).toContain('cost $` and $&#39; here')
    expect(html.match(/<p>(?:Before|After)<\/p>/g)).toHaveLength(2)
  })
  test('is never trusted more than the page around it, and as words where it asks for that', () => {
    const own = '<i>own</i>'
    const both = renderMarkdown('<b>mine</b>\n\n![[Theirs]]\n\n![[Mine]]', {
      resolveEmbed: (link) => (link.target === 'Theirs' ? { text: '<form>', escapeHtml: true } : own),
    })
    expect(both).toContain('<b>mine</b>')
    expect(both).toContain(own)
    expect(both).toContain('&lt;form')
    const resolveEmbed = () => ({ text: own, escapeHtml: false })
    expect(renderMarkdown('![[Mine]]', { ...published, resolveEmbed })).not.toContain('<i>')
  })
})
describe('code fences', () => {
  test('are listed under their language alone', () => {
    const source = '```js main.js\nlet a\n```\n\n- item\n\n  ```mermaid\n  graph TD\n  ```\n\n```\nplain\n```'
    expect(codeBlocks(source)).toEqual([
      { language: 'js', code: 'let a' },
      { language: 'mermaid', code: 'graph TD' },
      { language: '', code: 'plain' },
    ])
  })
  const code = (words: string, language: string) => (language === 'mermaid' ? `<figure>${words}</figure>` : null)
  draws([
    ['```mermaid Architecture\ngraph TD\n```', ['<figure>graph TD</figure>'], ['figcaption'], { code }],
    ['```js\n1 < 2\n```', ['<pre><code class="language-js">1 &lt; 2\n</code></pre>'], ['<figure'], { code }],
    [
      '```ts src/main.ts\nlet a = 1\n```',
      ['<figure class="code">', '<figcaption>src/main.ts</figcaption>', '<code class="language-ts">'],
    ],
  ])
})
describe('marks beyond CommonMark', () => {
  draws([
    ['a ==marked== H~2~O X^2^', ['<mark>marked</mark>', '<sub>2</sub>', '<sup>2</sup>']],
    ['costs ~5 and ~10 each, cd ~/foo and ~/bar', [], ['<sub>']],
    ['x^2 and y^3', [], ['<sup>']],
    ['a ~b\\ c~ ^b\\ c^ ~b\\~c~ d', ['<sub>', '<sup>', '<sub>b~c</sub>']],
    ['~a b~ c', [], ['<del>']],
    ['~~a b~~ c', ['<del>a b</del>']],
    ['ship it :rocket:', ['🚀'], [':rocket:']],
    ['note: this :not_an_emoji_name:', ['note: this :not_an_emoji_name:']],
    ['Text[^note-1].\n\n[^note-1]: The note.\n', ['id="fnref-note-1"', 'href="#fn-note-1"']],
    [
      'Text[^1].\n\n[^1]: The note.\n',
      ['id="fnref-1"', 'id="fn-1"', '<section class="footnotes">'],
      [],
      { footnotes: true },
    ],
  ])
})
describe('maths', () => {
  draws([
    ['mass $E=mc^2$ here', ['math-inline', 'katex'], ['math-block']],
    ['$\\ce{H2O}$', ['katex'], ['ParseError']],
    ['Say $x$ 1 time.\n', ['math-inline']],
    ['From $5-$10 a head, or $5 and $9.\n', ['$5-$10'], ['math-']],
    ['$$$$\n', [], ['math-block']],
    [
      '$$a \\\\ b \\tag{7}$$\n',
      [
        'katex-html math-tagged',
        '<span class="math-lines"><span class="katex-base">',
        '</span></span><span class="katex-tag">',
      ],
    ],
    ['$$a + b$$\n', ['katex-html'], ['math-tagged', 'math-lines']],
    ['Costs $$5 and $$6 in total.\n', [], ['math-']],
    [
      'The sum $$E = mc^2$$ sits here.\n',
      [
        '<p>The sum <span class="math-block" data-tex="E = mc^2"><span class="katex-display">',
        '</span> sits here.</p>',
      ],
    ],
    [
      '| a | b |\n| - | - |\n| $$2t\\langle a, b\\rangle$$ | $t$ |\n',
      ['<td><span class="math-block" data-tex="2t\\langle a, b\\rangle"><span class="katex-display">', 'math-inline'],
    ],
  ])
  test('display maths is drawn in every container and shape, the formula read without the container', () => {
    const proof = '0 \\le \\|a + t b\\|^2 = \\|a\\|^2 + 2t\\langle a, b\\rangle + t^2 \\|b\\|^2 .'
    const forms = [
      `$$${proof}$$\n`,
      `Before.\n\n$$\n${proof}\n$$\n\nAfter.\n`,
      `Before.\n$$${proof}$$\nAfter.\n`,
      `Before.\n$$\n${proof}\n$$\nAfter.\n`,
      `> **Proof.** Let $t$ be real.\n> $$${proof}$$\n> So it holds.\n`,
      `> Proof\n> $$\n> ${proof}\n> $$\n`,
      `> [!proof] Beweis\n> Let $t$ be real. Then\n> $$${proof}$$\n`,
      `> [!proof] Beweis\n> Let $t$ be real. Then $$${proof}$$ holds.\n`,
      `> [!proof] Beweis\n> $$\n> ${proof}\n> $$\n`,
      `> > $$\n> > ${proof}\n> > $$\n`,
      `- Proof\n  $$${proof}$$\n- next\n`,
      `- $$${proof}$$\n`,
      `1. Proof\n   $$\n   ${proof}\n   $$\n`,
      `- Proof, then $$${proof}$$ holds.\n`,
      `- $$\n${proof}\n$$\n`,
      `- item\n  > $$\n  > ${proof}\n  > $$\n`,
    ]
    const tex = `data-tex="${proof.replaceAll('<', '&lt;')}"`
    for (const doc of forms) {
      const html = renderMarkdown(doc)
      expect(html.match(/class="math-block"/g), doc).toHaveLength(1)
      expect(html, doc).toContain(tex)
      expect(html, doc).toContain('katex-display')
      expect(html.replace(/data-tex="[^"]*"/g, ''), doc).not.toContain('$')
      expect(html, doc).not.toMatch(/<p>(?:(?!<\/p>)[\s\S])*<(?:div|pre)\b/)
      for (const word of ['Before.', 'After.']) expect(html.includes(word), doc).toBe(doc.includes(word))
    }
  })
  test('an inline formula taller or deeper than a line marks the side it reaches past, a display one does not', () => {
    const struts = (source: string) => renderMarkdown(source).match(/class="katex-strut[^"]*"/g)
    expect(struts('$\\dfrac{a}{b}$')).toEqual(['class="katex-strut math-high math-deep"'])
    expect(struts('$x^{2^{k}}$')).toEqual(['class="katex-strut math-high"'])
    expect(struts('$x_{i_{j_k}} \\left(\\frac{a}{b}\\right)$')).toEqual(['class="katex-strut"'])
    expect(struts('$$\\dfrac{a}{b}$$')).toEqual(['class="katex-strut"'])
  })
  test('a formula cannot ask for a box bigger than the page', () => {
    const html = renderMarkdown('$$\\rule{99999em}{99999em}$$').replace(/ data-tex="[^"]*"/g, '')
    expect(html).toContain('katex')
    for (const size of html.matchAll(/(\d+(?:\.\d+)?)em/g)) expect(Number(size[1])).toBeLessThanOrEqual(100)
  })
})
describe('callouts', () => {
  draws([
    [
      '> [!WARNING]\n> Nothing to open.\n',
      ['<div class="callout callout-warning" data-callout="warning">', '<span>Warning</span>', 'Nothing to open.'],
      ['[!WARNING]', 'callout-fold', '<details'],
    ],
    ['> [!bug]\n> Broken.\n', ['class="callout-icon"']],
    ['> [!tldr]\n> Short.\n', ['class="callout callout-abstract"', 'data-callout="tldr"', '<span>TLDR</span>']],
    [
      '> [!recipe]\n> Flour.\n',
      ['<div class="callout" data-callout="recipe">', '<span>Recipe</span>'],
      ['callout-icon'],
    ],
    [
      '> [!note] Read this\n> Some **bold** words and $x$ too.\n',
      ['<span>Read this</span>', '<strong>bold</strong>', 'katex'],
      ['[!note]'],
    ],
    [
      '> [!warning]- Shut\n> Behind it.\n',
      [
        '<details class="callout callout-warning" data-callout="warning">',
        '<summary class="callout-title">',
        'class="callout-fold"',
        '<span>Shut</span>',
        'Behind it.',
      ],
      [']-'],
    ],
    ['> [!warning]+ Open\n> In front.\n', ['data-callout="warning" open>']],
    ['> [!note] Title\n> ---\n> body\n', ['data-callout="note"', '<span>Title</span>'], ['[!note]', '<blockquote>']],
    ['> [!note]\n> Heading\n> ---\n> body\n', ['data-callout="note"', '<span>Note</span>'], ['[!note]']],
    ['> [!note] Title\n> ===\n', ['data-callout="note"', '<span>Title</span>'], ['[!note]']],
    ['> Just a quote.\n', ['<blockquote>'], ['callout']],
    ['>     [!note] T\n', ['<blockquote>', '[!note]'], ['callout']],
    ['> \t[!note] T\n', ['data-callout="note"', '<span>T</span>'], ['[!note]']],
    ['> ```md\n> [!note] x\n> ```\n', ['<blockquote>', '[!note]'], ['callout']],
    ['> ~~~\n> [!note] x\n> ~~~\n', ['<blockquote>', '[!note]'], ['callout']],
    ['> ## [!note] x\n', ['<blockquote>', '[!note]'], ['callout']],
  ])
})
test.each([
  '> [!note] Trip\n> Pack the bags\n> %%\n> old plan\n> %%\n> Book the hotel\n\nafter',
  '> [!note] Trip\n> Pack the bags\n> <!--\n> old plan\n> -->\n> Book the hotel\n\nafter',
  '> Pack the bags\n> %%\n> old plan\n> %%\n> Book the hotel',
])('lines commented out in %j leave it one quote or callout', (note) => {
  const html = renderMarkdown(note)
  expect(html).not.toContain('old plan')
  expect(html.match(/<blockquote|callout-body/g)).toHaveLength(1)
  expect(html.slice(html.search(/<blockquote|callout-body/)).split(/<\/blockquote>|<\/div>/)[0]).toContain(
    'Book the hotel',
  )
})
test('an equation with a label is drawn without an error for the label', () => {
  const html = renderMarkdown('$$\nE = mc^2 \\label{eq:mass}\n$$\n')
  expect(html).toContain('class="math-block"')
  expect(html).not.toMatch(/color:#cc0000|>\\label</)
})
describe('definition lists and abbreviations', () => {
  const HTML = '*[HTML]: HyperText Markup Language\n\n'
  const shown = '<abbr title="HyperText Markup Language">HTML</abbr>'
  draws([
    [
      '**Pen**\n: *A* tool.\n: A place.\n',
      ['<dt><strong>Pen</strong></dt>', '<dd><em>A</em> tool.</dd>\n<dd>A place.</dd>'],
    ],
    ['One\n: first\n\nTwo\n: second\n', ['<dt>One</dt>', '<dt>Two</dt>']],
    ['Note: this is prose.\n', [], ['<dl>']],
    ['- Apple\n  : a red fruit\n- Banana\n  : a yellow fruit\n', ['<ul>'], ['<dt>- Apple</dt>']],
    ['1. Preheat the oven\n   : to 200 degrees\n2. Bake\n', ['<ol>'], ['1. Preheat']],
    ['## Glossary\n: words used in this note\n', ['<h2'], ['## Glossary']],
    [
      '*[C++]: a language\n*[日本]: Japan\n*[UN]: United Nations\n\nC++ and 日本 and UN, not UNIX.\n',
      ['<abbr title="a language">C++</abbr>', '<abbr title="Japan">日本</abbr>', 'Nations">UN</abbr>, not UNIX'],
    ],
    [`${HTML}I write HTML, not \`HTML\`.\n`, [`${shown}, not <code>HTML</code>`], ['*[HTML]']],
    ['I write HTML.\n\n*[HTML]: HyperText Markup Language\n', [shown]],
    ['*[amp]: ampersand\n\nTom & Jerry, and amp\n', ['Tom &amp; Jerry', '<abbr title="ampersand">amp</abbr>']],
    [`- a\n  \`\`\`\n  code\n\n${HTML}I write HTML.\n`, [shown]],
    [`${HTML}[link](https://e.com/HTML)\n`, ['href="https://e.com/HTML"']],
    ['*[HTML]: Markup\n*[HTML5]: Newer markup\n\nHTML5.\n', ['<abbr title="Newer markup">HTML5</abbr>']],
    ['*[X]: a "quoted" <thing>\n\nX marks it.\n', ['&quot;quoted&quot;'], ['<thing>']],
    ['```\n*[A]: one\n```ts\n*[B]: two\n```\n\nA and B.\n', ['*[A]: one'], ['<abbr']],
  ])
})
function running(html: string): string[] {
  const found: string[] = []
  if (/<[a-z]+[^>]*\son[a-z]+\s*=/i.test(html)) found.push('an element with an event handler')
  if (/(?:href|src)="[^"]*(?:javascript|vbscript|data:text|svg\+xml)/i.test(html)) found.push('a target that would run')
  return found
}
describe('an <iframe> a note wrote', () => {
  const TAG = '<iframe src="https://field.example.test/plan" height="300"></iframe>'
  test('is the same card whether the note is the reader’s own or a public page, alone or among words', () => {
    for (const options of [{}, published]) {
      const html = renderMarkdown(`${TAG}\n`, options)
      expect(html).toContain('class="embed-web embed-page"')
      expect(html).toContain('data-frame="https://field.example.test/plan"')
      expect(html).not.toContain('<iframe')
    }
    expect(renderMarkdown(`${TAG}\n`, published)).toContain('href="https://field.example.test/plan"')
    expect(renderMarkdown(`See ${TAG} for the plan.\n`)).toContain('class="embed-web embed-page"')
    expect(renderMarkdown(`See ${TAG} for the plan.\n`, published)).not.toContain('iframe')
  })
  test('is nothing at all where it points where a browser will not frame, and runs nothing it carried', () => {
    for (const tag of [
      '<iframe src="javascript:alert(1)"></iframe>',
      '<iframe src="/index.html"></iframe>',
      '<iframe src="http://x.dev/a"></iframe>',
      '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    ])
      for (const options of [{}, published]) expect(renderMarkdown(`${tag}\n`, options), tag).not.toContain('iframe')
    for (const tag of [
      '<iframe src="https://x.dev/a" onload="alert(1)"></iframe>',
      '<iframe src="https://x.dev/a?q=1&quot; onload=&quot;alert(1)"></iframe>',
      '<iframe src=\'https://x.dev/"onload="alert(1)\'></iframe>',
    ])
      expect(running(renderMarkdown(`${tag}\n`, published)), tag).toEqual([])
  })
  test('leaves what follows it in the same block, and each of several is its own card, closed or not', () => {
    const source = `${TAG}\n<p>My caption</p>\n\nnext\n`
    expect(renderMarkdown(source)).toContain('<p>My caption</p>')
    expect(renderMarkdown(source)).toContain('<p>next</p>')
    expect(renderMarkdown(source, published)).toContain('&lt;p&gt;My caption&lt;/p&gt;')
    const html = renderMarkdown(`${TAG}${TAG.replace('plan', 'one')}<iframe src="https://field.example.test/two">\n`)
    expect(html.match(/class="embed-web[^"]*embed-page"/g)).toHaveLength(3)
  })
  test('many that never close are read in time that grows with their number', () => {
    const render = (count: number) =>
      renderMarkdown(`${'<iframe src="https://field.example.test/plan">'.repeat(count)}\n`)
    expect(growth(render, 2_000)).toBeLessThan(GROWS_AT_MOST)
  }, 60_000)
})
describe('the markup of a document that is the reader’s own', () => {
  test('makes no frame, plugin, script or target that runs, however it is spelled', () => {
    for (const source of [
      '<div>\n<iframe src="https://x.dev/a"></iframe>\n</div>\n',
      '<div>\n<iframe src="javascript:parent.ran=1"></iframe>\n</div>\n',
      '<div><IFRAME\nsrcdoc="&lt;script&gt;parent.ran=1&lt;/script&gt;"></IFRAME></div>\n',
      '<div><iframe title="<iframe srcdoc=x>" srcdoc="&lt;script&gt;1&lt;/script&gt;"></div>\n',
      '<meta http-equiv="refresh" content="0;url=https://x.dev/">\n',
      'text <meta http-equiv="refresh" content="0;url=https://x.dev/"> text\n',
      '<div><frameset><frame src="https://x.dev/"></frameset></div>\n',
      '<p>a <object data="x.svg"></object></p>\n',
      '<div><embed src="x.svg"></div>\n',
      '<div><base href="https://x.dev/"></div>\n',
      '<div><link rel="stylesheet" href="https://x.dev/a.css"></div>\n',
      'a <script>parent.ran = 1</script> b\n',
      'text <svg><a xlink:href="javascript:parent.ran=1"><text>x</text></a></svg>\n',
      '<a href="javascript:parent.ran=1">x</a>\n',
      '<a href="&#106;avascript:parent.ran=1">x</a>\n',
      '<a href="&#x6A;avascript:parent.ran=1">x</a>\n',
      '<a href="&#106avascript:parent.ran=1">x</a>\n',
      '<a href="javascript&colon;parent.ran=1">x</a>\n',
      '<a href="java&Tab;script:parent.ran=1">x</a>\n',
      '<a href="java\tscript:parent.ran=1">x</a>\n',
      '<div><svg><a><set attributeName="href" to="javascript:parent.ran=1"/></a></svg></div>\n',
      '<p><a href="vbscript:msgbox(1)">x</a></p>\n',
    ]) {
      const html = renderMarkdown(source).replace(/<a class="embed-[^>]*>/g, '')
      expect(html, source).not.toMatch(/<(?:iframe|meta|frame|frameset|object|embed|base|link|script|a|set)\b/i)
    }
  })
  test('and markup that only shows something is markup as it always was', () => {
    for (const source of [
      '<div class="two-up">text</div>\n',
      '<details><summary>More</summary>text</details>\n',
      'a <u>word</u> and <kbd>Ctrl</kbd>\n',
      '<svg viewBox="0 0 10 10"><linearGradient id="g"/><rect width="10" height="10"/></svg>\n',
      '<a href="https://x.dev/">a page</a>\n',
      '<video src="clip.mp4"></video>\n',
    ])
      expect(renderMarkdown(source), source).not.toContain('&lt;')
  })
  const BLOCK = '<div id="dial">nothing yet</div>\n<script>alert(1)</script>\n'
  draws([
    [BLOCK, ['class="embed-web embed-html"', 'data-srcdoc='], ['<script', '<div id="dial"']],
    [BLOCK, ['&lt;script&gt;'], ['embed-html', 'data-srcdoc='], published],
  ])
})
describe('a note somebody else can reach', () => {
  draws(
    (
      [
        [
          'MAD ≈ P<sub>diast</sub> + (P<SUB>syst</SUB>), x<sup>2</sup>',
          ['P<sub>diast', 'P<sub>syst</sub>', 'x<sup>2</sup>'],
        ],
        ['a<sub>*i*</sub>', ['a<sub><em>i</em></sub>']],
        ['a<sub onclick=alert(1)>b</sub>', [], ['<sub onclick']],
        ['a<sub>left open', [], ['<sub>']],
        ['a<sub>b</sup>', [], ['<sub>']],
        ['[a](https://x.dev/?a=1&b=2)', ['href="https://x.dev/?a=1&amp;b=2"']],
        ['https://x.dev/?a&amp;b', ['href="https://x.dev/?a&amp;b">https://x.dev/?a&amp;b<']],
        ['<https://x.dev/&copy;>', ['href="https://x.dev/&amp;copy;">https://x.dev/&amp;copy;<']],
        ['[a](http://x.dev) [b](mailto:me@x.dev)', ['href="http://x.dev"', 'href="mailto:me@x.dev"']],
        ['[a](#heading) [b](notes/other.md)', ['href="#heading"', 'href="notes/other.md"']],
        ['![a](pictures/cat.png)', ['src="pictures/cat.png"']],
        ['![a](data:image/png;base64,iVBORw0KGgo=)', ['src="data:image/png']],
        ['[label]()', ['label'], ['href']],
      ] satisfies Row[]
    ).map(([source, has, lacks = []]): Row => [source, has, lacks, published]),
  )
  const IMG = '<img src=x onerror=alert(1)>'
  test.each([
    '[a](javascript:alert(1))',
    '[a](  javascript:alert(1))',
    '[a](JAVASCRIPT:alert(1))',
    '[a](javascript&colon;alert(1))',
    '[a](&#106;avascript:alert(1))',
    '[a](vbscript:msgbox(1))',
    '[a](data:text/html,BODY)',
    '<javascript:alert(1)>',
    '![a](javascript:alert(1))',
    '![x](data:text/html,<script>alert(1)</script>)',
    '![a"onerror=alert(1)](x.png)',
    '![a](x.png "t\\"onerror=alert(1)")',
    '[a](x.md "t\\"onmouseover=alert(1)")',
    'H~IMG~O',
    'X^IMG^',
    'a<sub>b IMG</sub>',
    '==IMG==',
    'a[^IMG]b',
    'a[^x"onmouseover=alert(1)]b',
    '[^x"onmouseover=alert(1)]: note',
    '# a"onmouseover=alert(1) b',
    '[toc]\n\n# a"onmouseover=alert(1) b',
    '*[X]: a"onmouseover=alert(1)\n\nX here.\n',
    'Term\n: IMG\n',
    '> [!note]\n> IMG\n',
    '$\\href{javascript:alert(1)}{x}$',
    '$\\htmlId{a"onmouseover=alert(1)}{x}$',
    '| a | b |\n| - | - |\n| IMG | x |',
    ':IMG:',
  ])('%j runs nothing there, nor in an export of one’s own, raw HTML aside', (source) => {
    const options = { footnotes: true, toc: true }
    const there = renderMarkdown(source.replaceAll('IMG', IMG), { ...options, ...published })
    expect(running(there.replace(/href="[^"]*&amp;[^"]*"/g, ''))).toEqual([])
    const own = renderMarkdown(source.replaceAll('IMG', 'plain words'), options)
    expect(running(own.replace(/href="[^"]*&amp;[^"]*"/g, ''))).toEqual([])
  })
})
describe('a named block on a page a link to it is followed on', () => {
  draws([
    ['- one ^abc\n- two\n', ['one <span id="^abc"></span>'], [], anchors],
    ['> said ^abc\n', ['said <span id="^abc"></span>'], [], anchors],
    ['_said_ ^abc\n', ['<em>said</em>', 'id="^abc"'], [], anchors],
    ['| a | b |\n| --- | --- |\n| 1 | 2 | ^t1\n| 3 | 4 |\n', ['<td>2 <span id="^t1"></span></td>'], [], anchors],
    [
      '| a | b |\n| - | - |\n| - | - | ^t1\n| - | -- |\n^t2\n',
      ['<th>b</th>', '<td>- <span id="^t1"></span></td>', '<td>-- <span id="^t2"></span></td>'],
      [],
      anchors,
    ],
    ...[
      ...['- | a | b |\n  | - | - |\n  | 1 | 2 | ^t1\n', '> | a | b |\n> | - | - |\n> | 1 | 2 |\n> ^t1\n'],
      ...['| a | b |\n| - | - |\n| 1 | 2 | 3 | ^t1\n', '> - a | b\n>   --- | ---\n>   1 | 2 | 3 ^t1\n'],
    ].map((table): Row => [table, ['<td>1</td>\n<td>2 <span id="^t1"></span></td>'], [], anchors]),
    ['> [!note] Said ^c\n> words\n', ['<span id="^c"></span>\n<div class="callout'], [], anchors],
    ['>\n> ^b\n> [!note] Said ^c\n', ['<div class="callout', 'id="^b"', 'id="^c"'], [], anchors],
    ['| a | b |\n| - | - |\n^t1\n', ['<th>b</th>'], ['id="^t1"'], anchors],
    ['| a | b |\n| - | - |\n| HTML | 2 |\n*[HTML]: Hyper ^t1\n', ['title="Hyper"'], ['\uE0F0'], anchors],
    ['text <b title="a ^id\nb">x</b>\n', [], ['\uE0F0', '<span id="^id"'], anchors],
    ['one ^a\r\n\r\ntwo ^b\r\n\r\nthree ^c', ['id="^a"', 'id="^b"', 'id="^c"'], [], anchors],
    ['one\r\n\r\n<div>\r\nz ^z\r\n</div>\r\n', [], ['id="^z"'], anchors],
  ])
  test.each([
    ['Words ^abc\n', '<p>Words <span id="^abc"></span></p>\n'],
    ['Words\n\n^abc\n', '<p>Words</p>\n<span id="^abc"></span>\n'],
    ['word\n^own\nmore\n', '<p>word <span id="^own"></span></p>\n<p>more</p>\n'],
    ['# Title ^abc\n', '<span id="^abc"></span>\n<h1>Title</h1>\n'],
  ])('%j has an id of its name, at the end of its words or above its heading', (source, html) => {
    expect(anchored(source).trimEnd()).toBe(html.trimEnd())
  })
  test.each([
    ['```ts\ncode\n``` ^abc\n', '```ts\ncode\n```\n'],
    ['<div title="a ^abc\n"></div>\n', '<div title="a\n"></div>\n'],
    ['$$\na\n$$ ^2\n', '$$\na\n$$\n'],
    ['- item\n\n  $$\n  a\n  $$ ^2\n', '- item\n\n  $$\n  a\n  $$\n'],
    ['--- ^id\n', '---\n'],
    ['*** ^id\n', '***\n'],
    ['$$x$$ ^id\n', '$$x$$\n'],
    ['[ref]: http://x ^id\n\n[ref]\n', '[ref]: http://x\n\n[ref]\n'],
    ['*[HTML]: Hyper Text ^id\n\nHTML here\n', '*[HTML]: Hyper Text\n\nHTML here\n'],
    ['<div>\nwords ^id\n</div>\n', '<div>\nwords\n</div>\n'],
    ['[r]: http://x\n[r]: http://y ^d\n\n> quote\n\n[r]\n', '[r]: http://x\n[r]: http://y\n\n> quote\n\n[r]\n'],
  ])('%j is drawn as without one, where a line cannot hold it', (named, plain) => {
    expect(anchored(named)).toBe(renderMarkdown(plain))
  })
  test('nobody else asked for one', () => {
    expect(renderMarkdown('Words ^abc\n')).toBe('<p>Words</p>\n')
  })
  test('draws the same page with its anchors off, in every order of these lines', () => {
    const lines = ['word', '- a', '> q', '[r]: http://x ^d', '$$x$$ ^e', '^own', '', 'more ^w']
    const named = lines.flatMap((one) =>
      lines.flatMap((two) => lines.map((three) => [one, two, three].join('\n') + '\n')),
    )
    const without = (html: string) => html.replace(/\s?<span id="\^[\w-]+"><\/span>/g, '')
    const tight = (html: string) => html.replace(/>\s+</g, '><').trim()
    const plain = (text: string) => text.replace(/[ \t]*\^\w+$/gm, '')
    const differ = named.filter((text) => tight(without(anchored(text))) !== tight(renderMarkdown(plain(text))))
    expect(differ).toEqual([])
  })
  test('hides no script target from what holds them back', () => {
    for (const source of [
      'word <a href="java ^a\nscript:alert(1)">x</a>\n',
      'word <a href="java\uE0F0a\uE0F1script:alert(1)">x</a>\n',
      '<a href="java\uE0F0a\uE0F1script:alert(1)">x</a>\n',
    ])
      expect(anchored(source), source).not.toMatch(/<a [^>]*href="java/)
    expect(anchored('word <a href="https://x.dev/ ^a\nb">x</a>\n')).toContain('<a href="https://x.dev/')
  })
  test('takes a tag no further than the next one that opens', async () => {
    const { blockAnchorsDrawn } = await import('./links')
    expect(blockAnchorsDrawn('<div <a title="\uE0F0x\uE0F1">y</a>\n')).toBe('<div <a title="">y</a>\n')
  })
  test('a link to one says it', () => {
    const page = (source: string) =>
      renderMarkdown(source, { resolveLink: (link) => ({ href: link.target, text: 'words' }) })
    expect(page('[[Note#^x]]\n')).toContain('href="Note#%5Ex"')
    expect(page('[[#^abc]]\n')).toContain('href="#%5Eabc"')
    expect(page('[[Note#Part]]\n')).toContain('href="Note#part"')
  })
})
describe('the widths a table keeps', () => {
  const table = (note: string) => `| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |${note}\n| 4 | 5 | 6 |\n`
  const kept = ' <!-- orden:widths 240,-,120 -->'
  draws([
    [table(kept), ['<table><colgroup><col width="240"><col><col width="120"></colgroup>'], ['orden:widths']],
    [`${TABLE}\n| 3 | 4 | <!-- orden:widths -,90 -->\n`, ['<colgroup><col><col width="90"></colgroup>']],
    ['words <!-- orden:widths 240,120 --> more\n', ['words'], ['orden']],
    ['```\n| 1 | 2 | <!-- orden:widths 90,- -->\n```\n', ['&lt;!-- orden:widths 90,- --&gt;']],
  ])
  test.each([
    ' <!-- orden:widths 240,120 -->',
    ' <!-- orden:widths 240,abc,1e9 -->',
    ' <!-- orden:widths -,-,- -->',
    ' <!-- orden:widths -->',
  ])('a note of%s says nothing', (note) => {
    expect(renderMarkdown(table(note))).toBe(renderMarkdown(table('')))
  })
  test('only the drawing keeps the note: plain words lose it like any comment', () => {
    expect(noteWithoutComments(table(kept))).not.toContain('orden')
    expect(withoutComments(table(kept))).toBe(table(' '))
  })
})
