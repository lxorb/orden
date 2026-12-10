import { describe, expect, test } from 'vitest'
import { growth, GROWS_AT_MOST } from '../../../scripts/growth'
import './eager'
import { noteWithoutComments, withoutComments } from './comments'
import { codeBlocks, documentTitle, frontMatter, frontMatterValue, renderMarkdown, stripFrontMatter } from './index'

test('front matter: is not rendered; can be read on its own; leaves a document without it alone; a block nobody closed is the note’s own words; answers a single field', () => {
  expect(renderMarkdown('---\ntitle: Hi\n---\n\nBody.\n')).not.toContain('title: Hi')
  expect(renderMarkdown('---\ntitle: Hi\n---\n\nBody.\n')).toContain('Body.')
  expect(frontMatter('---\ntitle: Hi\n---\n\nBody')).toBe('title: Hi')
  expect(frontMatter('No front matter')).toBeNull()
  expect(stripFrontMatter('# Title')).toBe('# Title')
  const open = '---\nstatus: done\n\n# Plan\n'
  const html = renderMarkdown(open, { properties: 'properties' })
  expect(frontMatter(open)).toBeNull()
  expect(stripFrontMatter(open)).toBe(open)
  expect(html).toContain('status: done')
  expect(html).not.toContain('class="properties"')
  const source = '---\ntitle: "Field Notes"\nauthor: Ada\nexport:\n  paper: A5\n---\n\nBody'
  expect(frontMatterValue(source, 'title')).toBe('Field Notes')
  expect(frontMatterValue(source, 'author')).toBe('Ada')
  expect(frontMatterValue(source, 'paper')).toBeNull()
  expect(frontMatterValue(source, 'missing')).toBeNull()
  expect(frontMatterValue('# No matter', 'title')).toBeNull()
})
test('titles: reads the first heading; is null when there is no heading', () => {
  expect(documentTitle('---\na: b\n---\n\n# Real title\n\ntext')).toBe('Real title')
  expect(documentTitle('just text')).toBeNull()
})
describe('a single newline', () => {
  test('breaks the line, always: there is no switch and no option that makes it a space', () => {
    expect(renderMarkdown('one\ntwo')).toContain('one<br>two')
    expect(renderMarkdown('one\ntwo', { escapeHtml: true })).toContain('one<br>two')
    expect(renderMarkdown('one\ntwo\nthree\n')).toBe('<p>one<br>two<br>three</p>\n')
  })
  test('a blank line is still a paragraph', () => {
    const html = renderMarkdown('one\n\ntwo')
    expect(html).toContain('<p>one</p>')
    expect(html).toContain('<p>two</p>')
  })
  test('the two-space and backslash hard breaks still work; a list is still a list, not one item with breaks in it', () => {
    expect(renderMarkdown('one  \ntwo')).toContain('one<br>two')
    expect(renderMarkdown('one\\\ntwo')).toContain('one<br>two')
    expect(renderMarkdown('- one\n- two\n').match(/<li>/g)).toHaveLength(2)
  })
  test('a fence keeps its own newlines', () => {
    expect(renderMarkdown('```\none\ntwo\n```\n')).not.toContain('<br>')
  })
})
describe('GitHub-flavoured basics', () => {
  test('renders headings, emphasis and code', () => {
    const html = renderMarkdown('# H\n\n**b** *i* `c`')
    expect(html).toContain('<h1>H</h1>')
    expect(html).toContain('<strong>b</strong>')
    expect(html).toContain('<em>i</em>')
    expect(html).toContain('<code>c</code>')
  })
  test('renders tables', () => {
    const html = renderMarkdown('| a | b |\n| - | - |\n| 1 | 2 |')
    expect(html).toContain('<table>')
    expect(html).toContain('<td>1</td>')
  })
  test('wraps every table in its own scroller, for the reader, the published page and an export alike', () => {
    const table = '| a | b |\n| - | - |\n| 1 | 2 |'
    for (const html of [
      renderMarkdown(table),
      renderMarkdown(table, { escapeHtml: true }),
      renderMarkdown(`- item\n\n  ${table.replaceAll('\n', '\n  ')}`, { toc: true }),
    ]) {
      expect(html).toMatch(/<div class="reading-table"><table>[\s\S]*<\/table>\n?<\/div>/)
      expect(html.split('<table>').length).toBe(html.split('class="reading-table"').length)
    }
  })
  test('renders task lists', () => {
    const html = renderMarkdown('- [x] done\n- [ ] open')
    expect(html).toContain('checked')
  })
  test('marks task items so a stylesheet can draw them', () => {
    const html = renderMarkdown('- [x] done\n- [ ] open\n- plain')
    expect(html).toContain('<li class="task-list-item is-done"><input checked=""')
    expect(html).toContain('<li class="task-list-item"><input disabled=""')
    expect(html).toContain('<li>plain</li>')
  })
  test('marks a link whose text is its address', () => {
    const html = renderMarkdown('See <https://a.dev> or https://b.dev or [here](https://c.dev).')
    expect(html).toContain('<a class="url" href="https://a.dev">https://a.dev</a>')
    expect(html).toContain('<a class="url" href="https://b.dev">https://b.dev</a>')
    expect(html).toContain('<a href="https://c.dev">here</a>')
  })
})
describe('a markdown link that names a note', () => {
  const resolveNoteHref = (target: string) => (target.toLowerCase().endsWith('two.md') ? '/public/two' : null)
  test('is left exactly as written where nobody can resolve it', () => {
    const html = renderMarkdown('see [the other](../Public/Two.md)')
    expect(html).toContain('<a href="../Public/Two.md">the other</a>')
  })
  test('points where the note is published where somebody can', () => {
    const html = renderMarkdown('see [the other](../Public/Two.md)', { resolveNoteHref })
    expect(html).toContain('<a href="/public/two">the other</a>')
  })
  test('keeps the heading the link named', () => {
    const html = renderMarkdown('see [there](../Public/Two.md#some-heading)', { resolveNoteHref })
    expect(html).toContain('<a href="/public/two#some-heading">there</a>')
  })
  test('and a note nobody published is words, the way an unresolved wikilink is', () => {
    const html = renderMarkdown('see [a draft](../Drafts/Three.md)', { resolveNoteHref })
    expect(html).toContain('a draft')
    expect(html).not.toContain('<a href="../Drafts/Three.md"')
  })
  test('leaves everything that is not a note alone', () => {
    const html = renderMarkdown('see [out](https://example.org/a.md) and [up](/already/there) and [it](#here)', {
      resolveNoteHref,
    })
    expect(html).toContain('href="https://example.org/a.md"')
    expect(html).toContain('href="/already/there"')
    expect(html).toContain('href="#here"')
  })
})
describe('headings and the table of contents', () => {
  const SOURCE = '# Title\n\n[toc]\n\n## Two words\n\n### Deeper, *with* `code`\n\n## Two words\n\nText'
  test('are plain by default', () => {
    const html = renderMarkdown(SOURCE)
    expect(html).toContain('<h1>Title</h1>')
    expect(html).toContain('<p>[toc]</p>')
  })
  test('get ids from their text when asked', () => {
    const html = renderMarkdown(SOURCE, { toc: true })
    expect(html).toContain('<h1 id="title">Title</h1>')
    expect(html).toContain('<h2 id="two-words">Two words</h2>')
    expect(html).toContain('<h3 id="deeper-with-code">Deeper, <em>with</em> <code>code</code></h3>')
  })
  test('keep ids apart when two headings read the same', () => {
    const html = renderMarkdown(SOURCE, { toc: true })
    expect(html).toContain('<h2 id="two-words-1">Two words</h2>')
  })
  test('turn [toc] into nested links', () => {
    const html = renderMarkdown(SOURCE, { toc: true })
    expect(html).not.toContain('[toc]')
    expect(html).toContain('<nav class="toc">')
    expect(html).toContain('<a href="#title">Title</a>')
    expect(html).toContain('<a href="#deeper-with-code">Deeper, with code</a>')
    expect(html).toMatch(/<li><a href="#two-words">Two words<\/a>\n?<ul>\n?<li><a href="#deeper-with-code">/)
  })
  test('accept [TOC] in capitals, as Typora does; leave a [toc] in running text alone; render nothing for a [toc] in a document without headings', () => {
    expect(renderMarkdown('# A\n\n[TOC]\n', { toc: true })).toContain('<nav class="toc">')
    expect(renderMarkdown('see [toc] here', { toc: true })).toContain('see [toc] here')
    expect(renderMarkdown('[toc]\n\ntext', { toc: true })).not.toContain('<nav')
  })
  test('keep a heading that says $& or $’ as it is written', () => {
    const html = renderMarkdown("# Costs $& prices\n\n[toc]\n\n## Before $' after\n\nText", {
      toc: true,
    })
    expect(html).toContain('<a href="#costs-prices">Costs $&amp; prices</a>')
    expect(html).toContain('<a href="#before-after">Before $&#39; after</a>')
    expect(html.match(/<p>Text<\/p>/g)).toHaveLength(1)
  })
  test('keep an embedded note that says $` or $’ as it is written', () => {
    const html = renderMarkdown('Before\n\n![[Note]]\n\nAfter', {
      resolveEmbed: () => "cost $` and $' here\n",
    })
    expect(html).toContain('cost $` and $&#39; here')
    expect(html.match(/<p>After<\/p>/g)).toHaveLength(1)
    expect(html.match(/<p>Before<\/p>/g)).toHaveLength(1)
  })
  test('show the HTML of an embedded note that asks for it as words, and only there', () => {
    const html = renderMarkdown('<b>mine</b>\n\n![[Theirs]]\n\n![[Mine]]', {
      resolveEmbed: (link) =>
        link.target === 'Theirs'
          ? { text: '<form action="https://evil.example">x</form>', escapeHtml: true }
          : '<i>own</i>',
    })
    expect(html).toContain('<b>mine</b>')
    expect(html).toContain('<i>own</i>')
    expect(html).not.toContain('<form')
    expect(html).toContain('&lt;form')
  })
  test('never trust an embed more than the page around it', () => {
    const html = renderMarkdown('![[Mine]]', {
      escapeHtml: true,
      resolveEmbed: () => ({ text: '<i>own</i>', escapeHtml: false }),
    })
    expect(html).not.toContain('<i>')
  })
})
describe('code fences', () => {
  test('are listed with their language', () => {
    const blocks = codeBlocks('```js\nlet a\n```\n\n- item\n\n  ```mermaid\n  graph TD\n  ```\n\n```\nplain\n```')
    expect(blocks).toEqual([
      { language: 'js', code: 'let a' },
      { language: 'mermaid', code: 'graph TD' },
      { language: '', code: 'plain' },
    ])
  })
  test('can be taken over by the caller', () => {
    const html = renderMarkdown('```mermaid\ngraph TD\n```\n\n```js\nlet a = 1 < 2\n```', {
      code: (code, language) => (language === 'mermaid' ? `<figure>${code}</figure>` : null),
    })
    expect(html).toContain('<figure>graph TD</figure>')
    expect(html).toContain('<pre><code class="language-js">let a = 1 &lt; 2\n</code></pre>')
  })
  test('are listed under the language alone, whatever else the fence says; say what they are, over the block; are left alone when they say nothing but their language', () => {
    expect(codeBlocks('```ts src/main.ts\nlet a\n```')).toEqual([{ language: 'ts', code: 'let a' }])
    const html = renderMarkdown('```ts src/main.ts\nlet a = 1\n```')
    expect(html).toContain('<figure class="code">')
    expect(html).toContain('<figcaption>src/main.ts</figcaption>')
    expect(html).toContain('<code class="language-ts">')
    expect(renderMarkdown('```ts\nlet a = 1\n```')).not.toContain('<figure')
  })
  test('keep a caller’s own frame rather than being framed twice; renders strikethrough', () => {
    const html = renderMarkdown('```mermaid Architecture\ngraph TD\n```', {
      code: (code) => `<figure class="diagram">${code}</figure>`,
    })
    expect(html).toContain('<figure class="diagram">graph TD</figure>')
    expect(html).not.toContain('figcaption')
    expect(renderMarkdown('~~gone~~')).toContain('<del>gone</del>')
  })
})
describe('Typora extensions', () => {
  test('highlights; subscript and superscript', () => {
    expect(renderMarkdown('a ==marked== b')).toContain('<mark>marked</mark>')
    const html = renderMarkdown('H~2~O and X^2^')
    expect(html).toContain('<sub>2</sub>')
    expect(html).toContain('<sup>2</sup>')
  })
  test('subscript and superscript stop at whitespace, like the editor', () => {
    expect(renderMarkdown('costs ~5 and ~10 each')).not.toContain('<sub>')
    expect(renderMarkdown('cd ~/foo and ~/bar')).not.toContain('<sub>')
    expect(renderMarkdown('x^2 and y^3')).not.toContain('<sup>')
    expect(renderMarkdown('a ~b\\ c~ d')).toContain('<sub>')
    expect(renderMarkdown('a ^b\\ c^ d')).toContain('<sup>')
    expect(renderMarkdown('a ~b\\~c~ d')).toContain('<sub>b~c</sub>')
    expect(renderMarkdown('~a b~ c')).not.toContain('<del>')
    expect(renderMarkdown('~~a b~~ c')).toContain('<del>a b</del>')
  })
  test('inline math', () => {
    const html = renderMarkdown('mass $E=mc^2$ here')
    expect(html).toContain('math-inline')
    expect(html).toContain('katex')
  })
  test('block math', () => {
    const html = renderMarkdown('$$\nE = mc^2\n$$\n')
    expect(html).toContain('math-block')
  })
  test('block math written on one line', () => {
    const html = renderMarkdown('$$E = mc^2$$\n')
    expect(html).toContain('math-block')
    expect(html).not.toContain('math-inline')
    expect(html).not.toContain('$')
  })
  test('a range of prices is not a formula', () => {
    const html = renderMarkdown('From $5-$10 a head.\n')
    expect(html).not.toContain('math-inline')
    expect(html).toContain('$5-$10')
    expect(renderMarkdown('Say $x$ 1 time.\n')).toContain('math-inline')
  })
  test('block math on one line among prose', () => {
    const html = renderMarkdown('Before.\n\n$$E = mc^2$$\n\nAfter.\n')
    expect(html).toContain('<p>Before.</p>')
    expect(html).toContain('math-block')
    expect(html).toContain('<p>After.</p>')
  })
  test('block math straight under a line of prose, in both shapes', () => {
    for (const doc of ['Before.\n$$E = mc^2$$\nAfter.\n', 'Before.\n$$\nE = mc^2\n$$\nAfter.\n']) {
      const html = renderMarkdown(doc)
      expect(html, doc).toContain('math-block')
      expect(html, doc).not.toContain('math-inline')
      expect(html, doc).toContain('Before.')
      expect(html, doc).toContain('After.')
    }
  })
  test('$$…$$ inside a line is display maths the paragraph holds; an empty pair of double dollars is not a formula', () => {
    const html = renderMarkdown('The sum $$E = mc^2$$ sits here.\n')
    expect(html).toMatch(/^<p>The sum <span class="math-block" data-tex="E = mc\^2"><span class="katex-display">/)
    expect(html).toContain('</span> sits here.</p>')
    expect(html).not.toContain('math-inline')
    expect(renderMarkdown('$$$$\n')).not.toContain('math-block')
    expect(renderMarkdown('Costs $$5 and $$6 in total.\n')).not.toContain('math-')
  })
  test('display maths is drawn in every container and shape, the formula read without the container', () => {
    const proof = '0 \\le \\|a + t b\\|^2 = \\|a\\|^2 + 2t\\langle a, b\\rangle + t^2 \\|b\\|^2 .'
    const forms = [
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
    }
    const cell = renderMarkdown('| a | b |\n| - | - |\n| $$2t\\langle a, b\\rangle$$ | $t$ |\n')
    expect(cell).toContain(
      '<td><span class="math-block" data-tex="2t\\langle a, b\\rangle"><span class="katex-display">',
    )
    expect(cell).toContain('math-inline')
  })
  test('an inline formula taller or deeper than a line marks the side it reaches past; an ordinary one and a display one are left alone', () => {
    const struts = (source: string) => renderMarkdown(source).match(/class="katex-strut[^"]*"/g)
    expect(struts('$\\dfrac{a}{b}$')).toEqual(['class="katex-strut math-high math-deep"'])
    expect(struts('$x^{2^{k}}$')).toEqual(['class="katex-strut math-high"'])
    expect(struts('$x_{i_{j_k}} \\left(\\frac{a}{b}\\right)$')).toEqual(['class="katex-strut"'])
    expect(struts('$f(x) = x^2 + \\hat{A}$')).toEqual([
      'class="katex-strut"',
      'class="katex-strut"',
      'class="katex-strut"',
    ])
    expect(struts('$$\\dfrac{a}{b}$$')).toEqual(['class="katex-strut"'])
  })
  test('renders chemical equations; leaves a lone dollar alone', () => {
    const html = renderMarkdown('$\\ce{H2O}$')
    expect(html).toContain('katex')
    expect(html).toContain('H')
    expect(html).not.toContain('ParseError')
    expect(renderMarkdown('costs $5 and $9')).not.toContain('katex')
  })
  test('a formula cannot ask for a box bigger than the page; emoji shortcodes become characters; a lone colon is left alone; an unknown shortcode is left as written', () => {
    const html = renderMarkdown('$$\\rule{99999em}{99999em}$$').replace(/ data-tex="[^"]*"/g, '')
    expect(html).toContain('katex')
    expect(html).not.toContain('99999em')
    for (const size of html.matchAll(/(\d+(?:\.\d+)?)em/g)) {
      expect(Number(size[1])).toBeLessThanOrEqual(100)
    }
    expect(renderMarkdown('ship it :rocket:')).toContain('🚀')
    expect(renderMarkdown('ship it :rocket:')).not.toContain(':rocket:')
    expect(renderMarkdown('note: this stays')).toContain('note: this stays')
    expect(renderMarkdown(':not_an_emoji_name:')).toContain(':not_an_emoji_name:')
  })
  test('callouts become labelled blocks', () => {
    const html = renderMarkdown('> [!WARNING]\n> Careful.\n')
    expect(html).toContain('data-callout="warning"')
    expect(html).toContain('class="callout callout-warning"')
    expect(html).toContain('<span>Warning</span>')
    expect(html).toContain('Careful.')
    expect(html).not.toContain('[!WARNING]')
  })
  test('a callout wears an icon of its own; an alias wears the look it names and keeps the word that was written', () => {
    expect(renderMarkdown('> [!bug]\n> Broken.\n')).toContain('class="callout-icon"')
    const html = renderMarkdown('> [!tldr]\n> The short of it.\n')
    expect(html).toContain('class="callout callout-abstract"')
    expect(html).toContain('data-callout="tldr"')
    expect(html).toContain('<span>TLDR</span>')
  })
  test('a type nothing knows is still a callout, under its own name', () => {
    const html = renderMarkdown('> [!recipe]\n> Flour, water, salt.\n')
    expect(html).toContain('<div class="callout" data-callout="recipe">')
    expect(html).toContain('<span>Recipe</span>')
    expect(html).not.toContain('callout-icon')
    expect(html).toContain('Flour, water, salt.')
  })
  test('a title of the writer’s own stands in for the type', () => {
    const html = renderMarkdown('> [!tip] Mind the gap\n> Between the train and the platform.\n')
    expect(html).toContain('<span>Mind the gap</span>')
    expect(html).toContain('Between the train and the platform.')
    expect(html).not.toContain('Mind the gap</p>\n<p>Mind the gap')
  })
  test('the marker goes and what was written beside it stays', () => {
    const html = renderMarkdown('> [!note] Read this\n> Some **bold** words and $x$ too.\n')
    expect(html).not.toContain('[!note]')
    expect(html).toContain('<strong>bold</strong>')
    expect(html).toContain('katex')
  })
  test('the fold sign is not words', () => {
    const html = renderMarkdown('> [!warning]- Shut\n> Behind it.\n')
    expect(html).toContain('<span>Shut</span>')
    expect(html).not.toContain(']-')
  })
  test('a fold sign makes the callout a details, shut on a minus', () => {
    const html = renderMarkdown('> [!warning]- Shut\n> Behind it.\n')
    expect(html).toContain('<details class="callout callout-warning" data-callout="warning">')
    expect(html).toContain('<summary class="callout-title">')
    expect(html).toContain('class="callout-fold"')
    expect(html).toContain('Behind it.')
    expect(html).toContain('</details>')
  })
  test('a plus opens it, and leaves it foldable', () => {
    const html = renderMarkdown('> [!warning]+ Open\n> In front.\n')
    expect(html).toContain('data-callout="warning" open>')
    expect(html).toContain('<summary class="callout-title">')
  })
  test('no sign at all is a callout that does not fold', () => {
    const html = renderMarkdown('> [!warning]\n> Nothing to open.\n')
    expect(html).toContain('<div class="callout callout-warning" data-callout="warning">')
    expect(html).toContain('<p class="callout-title">')
    expect(html).not.toContain('callout-fold')
    expect(html).not.toContain('<details')
  })
  test('an ordinary quote stays a quote', () => {
    const html = renderMarkdown('> Just a quote.\n')
    expect(html).toContain('<blockquote>')
    expect(html).not.toContain('callout')
  })
  test.each([
    ['indented code', '>     [!note] T\n'],
    ['tab-indented code', '> \t[!note] T\n'],
    ['a backtick fence', '> ```md\n> [!note] x\n> ```\n'],
    ['a tilde fence', '> ~~~\n> [!note] x\n> ~~~\n'],
    ['a heading', '> ## [!note] x\n'],
  ])('a quote opening with %s that reads like a marker stays a quote', (_, source) => {
    const html = renderMarkdown(source)
    expect(html).toContain('<blockquote>')
    expect(html).toContain('[!note]')
    expect(html).not.toContain('callout')
  })
  test.each([
    ['a rule under the title', '> [!note] Title\n> ---\n> body\n', 'Title'],
    ['a heading under the marker', '> [!note]\n> Heading\n> ---\n> body\n', 'Note'],
    ['a double rule under the title', '> [!note] Title\n> ===\n', 'Title'],
  ])('a callout with %s is still a callout', (_, source, title) => {
    const html = renderMarkdown(source)
    expect(html).toContain('data-callout="note"')
    expect(html).toContain(`<span>${title}</span>`)
    expect(html).not.toContain('[!note]')
    expect(html).not.toContain('<blockquote>')
  })
  test('footnotes link both ways', () => {
    const html = renderMarkdown('Text[^1].\n\n[^1]: The note.\n', { footnotes: true })
    expect(html).toContain('id="fnref-1"')
    expect(html).toContain('id="fn-1"')
    expect(html).toContain('<section class="footnotes">')
  })
})
describe('raw HTML', () => {
  test('is preserved for local use; is shown as text when publishing', () => {
    expect(renderMarkdown('<u>underlined</u>')).toContain('<u>underlined</u>')
    expect(renderMarkdown('<video src="clip.mp4"></video>')).toContain('<video')
    const html = renderMarkdown('<script>alert(1)</script>', { escapeHtml: true })
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
  })
  test('escapes inline HTML too', () => {
    const html = renderMarkdown('text <img src=x onerror=alert(1)> more', { escapeHtml: true })
    expect(html).not.toContain('onerror=alert(1)>')
    expect(html).toContain('&lt;img')
  })
  test('markdown itself still renders when publishing', () => {
    const html = renderMarkdown('# Title\n\n**bold** and [a link](https://x.dev)', {
      escapeHtml: true,
    })
    expect(html).toContain('<h1>Title</h1>')
    expect(html).toContain('<strong>bold</strong>')
    expect(html).toContain('href="https://x.dev"')
  })
})
describe('an <iframe> a note wrote', () => {
  const TAG = '<iframe src="https://field.example.test/plan" height="300"></iframe>'
  test('is the same card whether the note is the reader’s own or a public page', () => {
    for (const options of [{}, { escapeHtml: true }]) {
      const html = renderMarkdown(`${TAG}\n`, options)
      expect(html, JSON.stringify(options)).toContain('class="embed-web embed-page"')
      expect(html, JSON.stringify(options)).toContain('field.example.test')
      expect(html, JSON.stringify(options)).toContain('data-frame="https://field.example.test/plan"')
      expect(html, JSON.stringify(options)).not.toContain('<iframe')
    }
  })
  test('and on a page, which runs nothing, the card is a link to the page itself; inside a sentence as well as on a line of its own', () => {
    expect(renderMarkdown(`${TAG}\n`, { escapeHtml: true })).toContain('href="https://field.example.test/plan"')
    const html = renderMarkdown(`See ${TAG} for the plan.\n`)
    expect(html).toContain('class="embed-web embed-page"')
    expect(html).not.toContain('iframe>')
    expect(renderMarkdown(`See ${TAG} for the plan.\n`, { escapeHtml: true })).not.toContain('iframe')
  })
  test('and a tag pointing where a browser will not frame is nothing at all', () => {
    for (const tag of [
      '<iframe src="javascript:alert(1)"></iframe>',
      '<iframe src="/index.html"></iframe>',
      '<iframe src="http://x.dev/a"></iframe>',
      '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    ]) {
      for (const options of [{}, { escapeHtml: true }]) {
        expect(renderMarkdown(`${tag}\n`, options), tag).not.toContain('iframe')
      }
    }
  })
  test('and nothing a tag carried can run on a page built from it', () => {
    for (const tag of [
      '<iframe src="javascript:alert(1)"></iframe>',
      '<iframe src="https://x.dev/a" onload="alert(1)"></iframe>',
      '<iframe src="https://x.dev/a?q=1&quot; onload=&quot;alert(1)"></iframe>',
      '<iframe src=\'https://x.dev/"onload="alert(1)\'></iframe>',
      '<iframe src="https://x.dev/a" height="1" onmouseover="alert(1)"></iframe>',
    ]) {
      expect(running(renderMarkdown(`${tag}\n`, { escapeHtml: true })), tag).toEqual([])
    }
  })
  test('and what follows the frame in the same block is still there', () => {
    const source = `${TAG}\n<p>My caption paragraph</p>\n\nnext\n`
    const own = renderMarkdown(source)
    expect(own).toContain('class="embed-web embed-page"')
    expect(own).toContain('<p>My caption paragraph</p>')
    expect(own).toContain('<p>next</p>')
    expect(own).not.toContain('<iframe')
    const published = renderMarkdown(source, { escapeHtml: true })
    expect(published).toContain('class="embed-web embed-page"')
    expect(published).toContain('&lt;p&gt;My caption paragraph&lt;/p&gt;')
    expect(published).not.toContain('<iframe')
  })
  test('many that never close are read in time that grows with their number', () => {
    const render = (count: number) =>
      renderMarkdown(`${'<iframe src="https://field.example.test/plan">'.repeat(count)}\n`)
    expect(growth(render, 2_000)).toBeLessThan(GROWS_AT_MOST)
  }, 60_000)
  test('each of several in a row is its own card, closed or not', () => {
    const html = renderMarkdown(`${TAG}${TAG.replace('plan', 'one')}<iframe src="https://field.example.test/two">\n`)
    expect(html.match(/class="embed-web[^"]*embed-page"/g)).toHaveLength(3)
    expect(html).not.toContain('<iframe')
  })
})
describe('the markup of a document that is the reader’s own', () => {
  test('makes no frame inside a block, only the card a frame on its own is', () => {
    const html = renderMarkdown('<div>\n<iframe src="https://x.dev/a"></iframe>\n</div>\n')
    expect(html).toContain('class="embed-web')
    expect(html).not.toContain('<iframe')
    for (const block of [
      '<div>\n<iframe src="javascript:parent.ran=1"></iframe>\n</div>\n',
      '<div><iframe srcdoc="&lt;script&gt;parent.ran=1&lt;/script&gt;"></iframe></div>\n',
      '<div><IFRAME\nsrcdoc="&lt;script&gt;parent.ran=1&lt;/script&gt;"></IFRAME></div>\n',
      '<div><iframe title="<iframe srcdoc=x>" srcdoc="&lt;script&gt;1&lt;/script&gt;"></div>\n',
    ]) {
      expect(renderMarkdown(block), block).not.toMatch(/<iframe/i)
    }
  })
  test('sends the window nowhere and names no frame or plugin of its own', () => {
    for (const source of [
      '<meta http-equiv="refresh" content="0;url=https://x.dev/">\n',
      'text <meta http-equiv="refresh" content="0;url=https://x.dev/"> text\n',
      '<div><frameset><frame src="https://x.dev/"></frameset></div>\n',
      '<p>a <object data="x.svg"></object></p>\n',
      '<div><embed src="x.svg"></div>\n',
      '<div><base href="https://x.dev/"></div>\n',
      '<div><link rel="stylesheet" href="https://x.dev/a.css"></div>\n',
    ]) {
      expect(renderMarkdown(source), source).not.toMatch(/<(?:meta|frame|frameset|object|embed|base|link)\b/i)
    }
  })
  test('has no script mid-sentence, which runs in the frame an export is printed in', () => {
    const html = renderMarkdown('a <script>parent.ran = 1</script> b\n')
    expect(html).not.toMatch(/<script/i)
    expect(html).toContain('&lt;script&gt;')
  })
  test('has no target that runs, however it is spelled', () => {
    for (const source of [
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
      const html = renderMarkdown(source)
      expect(html, source).not.toMatch(/<(?:a|set)\b/i)
    }
  })
  test('and markup that only shows something is markup as it always was', () => {
    for (const source of [
      '<div class="two-up">text</div>\n',
      '<details><summary>More</summary>text</details>\n',
      'a <u>word</u> and <kbd>Ctrl</kbd>\n',
      '<svg viewBox="0 0 10 10"><linearGradient id="g"/><rect width="10" height="10"/></svg>\n',
      '<a href="https://x.dev/">a page</a>\n',
    ]) {
      expect(renderMarkdown(source), source).not.toContain('&lt;')
    }
  })
})
describe('a block of HTML that does something', () => {
  const BLOCK = '<div id="dial">nothing yet</div>\n<script>alert(1)</script>\n'
  test('is a card that runs it elsewhere, in a document that is the reader’s own', () => {
    const html = renderMarkdown(BLOCK)
    expect(html).toContain('class="embed-web embed-html"')
    expect(html).toContain('data-srcdoc=')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<div id="dial"')
  })
  test('and is the characters it is made of in a note somebody else can reach; HTML that only shows something is markup in the first and text in the second', () => {
    const html = renderMarkdown(BLOCK, { escapeHtml: true })
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('embed-html')
    expect(html).not.toContain('data-srcdoc=')
    expect(renderMarkdown('<div class="two-up">text</div>\n')).toContain('<div class="two-up">')
    expect(renderMarkdown('<div class="two-up">text</div>\n', { escapeHtml: true })).toContain('&lt;div')
  })
})
describe('definition lists', () => {
  test('renders a term and its meaning; takes several meanings for one term', () => {
    expect(renderMarkdown('Markdown\n: A way of writing.\n')).toContain('<dt>Markdown</dt>')
    expect(renderMarkdown('Markdown\n: A way of writing.\n')).toContain('<dd>A way of writing.</dd>')
    const html = renderMarkdown('Pen\n: A tool for writing.\n: A place for pigs.\n')
    expect(html.match(/<dd>/g)).toHaveLength(2)
  })
  test('takes several terms in one list', () => {
    const html = renderMarkdown('One\n: first\n\nTwo\n: second\n')
    expect(html.match(/<dt>/g)).toHaveLength(2)
  })
  test('formats inside a term and a meaning', () => {
    const html = renderMarkdown('**Bold**\n: with *emphasis*\n')
    expect(html).toContain('<dt><strong>Bold</strong></dt>')
    expect(html).toContain('<em>emphasis</em>')
  })
  test('leaves a plain paragraph alone; leaves a colon in prose alone', () => {
    const html = renderMarkdown('Just a line of prose.\n')
    expect(html).not.toContain('<dl>')
    expect(renderMarkdown('Note: this is prose.\n')).not.toContain('<dl>')
  })
})
describe('abbreviations', () => {
  const SOURCE = '*[HTML]: HyperText Markup Language\n\nI write HTML every day.\n'
  test('marks a term of any script or ending in a symbol, and none inside a longer word', () => {
    const html = renderMarkdown(
      '*[C++]: a language\n*[日本]: Japan\n*[UN]: United Nations\n\nC++ and 日本 and UN, not UNIX.\n',
    )
    expect(html).toContain('<abbr title="a language">C++</abbr>')
    expect(html).toContain('<abbr title="Japan">日本</abbr>')
    expect(html).toContain('<abbr title="United Nations">UN</abbr>,')
    expect(html).toContain('not UNIX')
    expect(html.match(/<abbr/g)).toHaveLength(3)
  })
  test('expands a defined word; does not print the definition itself; works when the definition comes after the use', () => {
    expect(renderMarkdown(SOURCE)).toContain('<abbr title="HyperText Markup Language">HTML</abbr>')
    expect(renderMarkdown(SOURCE)).not.toContain('*[HTML]')
    const html = renderMarkdown('I write HTML.\n\n*[HTML]: HyperText Markup Language\n')
    expect(html).toContain('<abbr title="HyperText Markup Language">HTML</abbr>')
  })
  test('leaves the name inside a character reference alone', () => {
    const html = renderMarkdown('*[amp]: ampersand\n\nTom & Jerry, and amp on its own\n')
    expect(html).toContain('Tom &amp; Jerry')
    expect(html).toContain('<abbr title="ampersand">amp</abbr> on its own')
    expect(html.match(/<abbr/g)).toHaveLength(1)
  })
  test('is defined after a fence that ended with the list item it was in', () => {
    const html = renderMarkdown('- a\n  ```\n  code\n\n*[HTML]: HyperText Markup Language\n\nI write HTML.\n')
    expect(html).toContain('<abbr title="HyperText Markup Language">HTML</abbr>')
  })
  test('leaves code alone', () => {
    const html = renderMarkdown('*[HTML]: HyperText Markup Language\n\n`HTML` and HTML\n')
    expect(html).toContain('<code>HTML</code>')
    expect(html.match(/<abbr/g)).toHaveLength(1)
  })
  test('does not reach inside an attribute', () => {
    const html = renderMarkdown('*[HTML]: Markup\n\n[link](https://e.com/HTML)\n')
    expect(html).toContain('href="https://e.com/HTML"')
  })
  test('matches whole words only', () => {
    const html = renderMarkdown('*[IT]: Information Technology\n\nlittle bits\n')
    expect(html).not.toContain('<abbr')
  })
  test('prefers the longer of two definitions', () => {
    const html = renderMarkdown('*[HTML]: Markup\n*[HTML5]: Newer markup\n\nHTML5 is here.\n')
    expect(html).toContain('<abbr title="Newer markup">HTML5</abbr>')
  })
  test('escapes what it puts in the title', () => {
    const html = renderMarkdown('*[X]: a "quoted" <thing>\n\nX marks it.\n')
    expect(html).toContain('&quot;quoted&quot;')
    expect(html).not.toContain('<thing>')
  })
  test('a definition inside a fence defines nothing', () => {
    const html = renderMarkdown('```\n*[HTML]: Markup\n```\n\nHTML here.\n')
    expect(html).not.toContain('<abbr')
    expect(html).toContain('*[HTML]: Markup')
  })
  test('a fence carrying a language does not close the fence above it', () => {
    const html = renderMarkdown('```\n*[A]: one\n```ts\n*[B]: two\n```\n\nA and B.\n')
    expect(html).not.toContain('<abbr')
  })
})
describe('what a note cannot do to the page around it', () => {
  const published = (source: string) => renderMarkdown(source, { escapeHtml: true })
  test('subscript and superscript are text, not markup; subscript and superscript still render what they are for', () => {
    expect(published('H~<img src=x onerror=alert(1)>~O')).not.toContain('<img src=x')
    expect(published('X^<img src=x onerror=alert(1)>^')).not.toContain('<img src=x')
    expect(published('a ~</p><script>alert(1)</script>~ b')).not.toContain('<script>')
    const html = published('H~2~O and X^2^')
    expect(html).toContain('<sub>2</sub>')
    expect(html).toContain('<sup>2</sup>')
  })
  test('so do the sub and sup tags an AI answer writes, and nothing else they hold', () => {
    const html = published('MAD ≈ P<sub>diast</sub> + ⅓ × (P<SUB>syst</SUB> − P<sub>diast</sub>), x<sup>2</sup>')
    expect(html).toContain('P<sub>diast</sub>')
    expect(html).toContain('P<sub>syst</sub>')
    expect(html).toContain('x<sup>2</sup>')
    expect(published('a<sub>*i*</sub>')).toContain('a<sub><em>i</em></sub>')
    expect(published('a<sub onclick=alert(1)>b</sub>')).not.toContain('<sub onclick')
    expect(published('a<sub>b <img src=x onerror=alert(1)></sub>')).not.toContain('<img src=x')
    expect(published('a<sub>left open')).not.toContain('<sub>')
    expect(published('a<sub>b</sup>')).not.toContain('<sub>')
  })
  const noHandlers = (html: string) => expect(html).not.toMatch(/<[a-z]+[^>]*\son[a-z]+\s*=/i)
  test('a footnote name cannot break out of the attribute it sits in; a footnote name cannot open a tag of its own', () => {
    const html = published('Text[^a"onmouseover=alert(1)].')
    noHandlers(html)
    expect(html).not.toContain('"onmouseover')
    expect(published('Text[^<svg/onload=alert(1)>].')).not.toContain('<svg')
    noHandlers(published('T[^x].\n\n[^x"onmouseover=alert(1)]: note\n'))
  })
  test('a footnote still links both ways with an ordinary name', () => {
    const html = renderMarkdown('Text[^note-1].\n\n[^note-1]: The note.\n', { footnotes: true })
    expect(html).toContain('id="fnref-note-1"')
    expect(html).toContain('href="#fn-note-1"')
    expect(html).toContain('id="fn-note-1"')
  })
  test('a link cannot carry a scheme the browser would run', () => {
    for (const target of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
    ]) {
      const html = published(`[click](${target})`)
      expect(html, target).not.toContain('href=')
      expect(html).toContain('click')
    }
  })
  test('an entity in a target cannot grow into a scheme; an image cannot either; an autolink cannot either', () => {
    for (const target of ['javascript&colon;alert(1)', '&#106;avascript:alert(1)']) {
      const html = published(`[click](${target})`)
      expect(html, target).toContain('&amp;')
      expect(html, target).not.toMatch(/href="[^"]*javascript:/i)
    }
    expect(published('![x](javascript:alert(1))')).not.toContain('src=')
    expect(published('![x](data:text/html,<script>alert(1)</script>)')).not.toContain('src=')
    expect(published('<javascript:alert(1)>')).not.toContain('href=')
  })
  test('the links people actually write still work', () => {
    expect(published('[a](https://x.dev/p?q=1)')).toContain('href="https://x.dev/p?q=1"')
    expect(published('[a](http://x.dev)')).toContain('href="http://x.dev"')
    expect(published('[a](mailto:me@x.dev)')).toContain('href="mailto:me@x.dev"')
    expect(published('[a](#heading)')).toContain('href="#heading"')
    expect(published('[a](notes/other.md)')).toContain('href="notes/other.md"')
    expect(published('![a](pictures/cat.png)')).toContain('src="pictures/cat.png"')
    expect(published('![a](data:image/png;base64,iVBORw0KGgo=)')).toContain('src="data:image/png')
  })
  test('a link with no target yet is words, not a link to this page', () => {
    const html = published('[label]()')
    expect(html).toContain('label')
    expect(html).not.toContain('href')
  })
  test('an ampersand in a URL is written as one entity', () => {
    const html = published('[a](https://x.dev/?a=1&b=2)')
    expect(html).toContain('href="https://x.dev/?a=1&amp;b=2"')
    expect(html).not.toContain('&amp;amp;')
  })
})
const HOSTILE = [
  '[a](javascript:alert(1))',
  '[a](  javascript:alert(1))',
  '[a](JAVASCRIPT:alert(1))',
  '[a](vbscript:msgbox(1))',
  '[a](data:text/html,BODY)',
  '<javascript:alert(1)>',
  '![a](javascript:alert(1))',
  '![a"onerror=alert(1)](x.png)',
  '![a](x.png "t\\"onerror=alert(1)")',
  '[a](x.md "t\\"onmouseover=alert(1)")',
  'H~IMG~O',
  'X^IMG^',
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
]
const IMG = '<img src=x onerror=alert(1)>'
function running(html: string): string[] {
  const found: string[] = []
  if (/<[a-z]+[^>]*\son[a-z]+\s*=/i.test(html)) found.push('an element with an event handler')
  if (/(?:href|src)="[^"]*(?:javascript|vbscript|data:text|svg\+xml)/i.test(html)) {
    found.push('a target that would run')
  }
  return found
}
describe('the whole sweep', () => {
  test('nothing a note writes can run, when publishing', () => {
    for (const source of HOSTILE) {
      const html = renderMarkdown(source.replaceAll('IMG', IMG), {
        escapeHtml: true,
        footnotes: true,
        toc: true,
      })
      expect(running(html), source).toEqual([])
    }
  })
  test('nor when rendering for a local export, raw HTML aside', () => {
    for (const source of HOSTILE) {
      const html = renderMarkdown(source.replaceAll('IMG', 'plain words'), {
        footnotes: true,
        toc: true,
      })
      expect(running(html), source).toEqual([])
    }
  })
})
describe('nesting thousands deep', () => {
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
  test('nesting anybody writes is still read', () => {
    expect(renderMarkdown('> > a')).toContain('<blockquote>')
  })
})
test('a markdown picture with a size after a bar: is drawn at that size, as Obsidian does; and words after a bar are words', () => {
  expect(renderMarkdown('![\\|100x200](a.png)')).toContain('<img src="a.png" alt="" width="100" height="200">')
  expect(renderMarkdown('![a cat|300](a.png)')).toContain('<img src="a.png" alt="a cat" width="300">')
  expect(renderMarkdown('![a|b](a.png)')).toContain('alt="a|b"')
})
describe('a named block on a page a link to it is followed on', () => {
  const anchored = (source: string) => renderMarkdown(source, { blockAnchors: true })
  test('has an id of its name, at the end of its words', () => {
    expect(anchored('Words ^abc\n')).toBe('<p>Words <span id="^abc"></span></p>\n')
    expect(anchored('- one ^abc\n- two\n')).toContain('one <span id="^abc"></span>')
    expect(anchored('> said ^abc\n')).toContain('said <span id="^abc"></span>')
    expect(anchored('_said_ ^abc\n')).toContain('<em>said</em>')
    expect(anchored('Words\n\n^abc\n')).toContain('<p>Words</p>\n<span id="^abc"></span>')
  })
  test('is drawn as without one, where a line cannot hold it', () => {
    for (const [named, plain] of [
      ['# Title ^abc\n', '# Title\n'],
      ['> [!note] ^abc\n> said\n', '> [!note]\n> said\n'],
      ['```ts\ncode\n``` ^abc\n', '```ts\ncode\n```\n'],
      ['<div title="a ^abc\n"></div>\n', '<div title="a\n"></div>\n'],
    ] as const) {
      expect(anchored(named)).toBe(renderMarkdown(plain))
    }
  })
  test('nobody else asked for one', () => {
    expect(renderMarkdown('Words ^abc\n')).toBe('<p>Words</p>\n')
  })
})
describe('a link to a block', () => {
  const page = (source: string) =>
    renderMarkdown(source, { resolveLink: (link) => ({ href: link.target, text: 'words' }) })
  test('says the block', () => {
    expect(page('[[Note#^x]]\n')).toContain('href="Note#%5Ex"')
    expect(page('[[#^abc]]\n')).toContain('href="#%5Eabc"')
    expect(page('[[Note#Part]]\n')).toContain('href="Note#part"')
  })
})
describe('a named block on a line that is no words of a paragraph or an item', () => {
  const anchored = (source: string) => renderMarkdown(source, { blockAnchors: true })
  test('is drawn as without one', () => {
    for (const [named, plain] of [
      ['$$\na ^2\n$$\n', '$$\na\n$$\n'],
      ['- item\n\n  $$\n  a ^2\n  $$\n', '- item\n\n  $$\n  a\n  $$\n'],
      ['--- ^id\n', '---\n'],
      ['*** ^id\n', '***\n'],
      ['___ ^id\n', '___\n'],
      ['$$x$$ ^id\n', '$$x$$\n'],
      ['[ref]: http://x ^id\n\n[ref]\n', '[ref]: http://x\n\n[ref]\n'],
      ['*[HTML]: Hyper Text ^id\n\nHTML here\n', '*[HTML]: Hyper Text\n\nHTML here\n'],
      ['<div>\nwords ^id\n</div>\n', '<div>\nwords\n</div>\n'],
    ] as const) {
      expect(anchored(named)).toBe(renderMarkdown(plain))
    }
  })
  test('never leaves a mark in an attribute', () => {
    const html = anchored('text <b title="a ^id\nb">x</b>\n')
    expect(html).not.toContain('')
    expect(html).not.toContain('<span id="^id"')
  })
  test('a table row holds one in its last cell', () => {
    const html = anchored('| a | b |\n| --- | --- |\n| 1 | 2 | ^t1\n| 3 | 4 |\n')
    expect(html).toContain('<span id="^t1"></span>')
    expect(html.match(/<td/g)).toHaveLength(4)
  })
})
describe('a named block, as a page holds it', () => {
  const anchored = (source: string) => renderMarkdown(source, { blockAnchors: true })
  const without = (html: string) => html.replace(/\s?<span id="\^[\w-]+"><\/span>/g, '')
  const tight = (html: string) => html.replace(/>\s+</g, '><').trim()
  test('on its own line under words is a break between them, as everywhere else; under a definition it cannot name goes, and what is under it stays one', () => {
    expect(anchored('word\n^own\nmore\n')).toBe('<p>word <span id="^own"></span></p>\n<p>more</p>\n')
    expect(without(anchored('- a\n^own\n- b\n'))).toBe(renderMarkdown('- a\n\n- b\n'))
    expect(anchored('- a\n^own\n- b\n')).toContain('<span id="^own">')
    expect(anchored('Words\n\n^abc\nmore\n')).toContain('<p>more</p>')
    expect(without(anchored('word\n^own\n[ref]: http://x ^d\n\n[ref]\n'))).toBe(
      renderMarkdown('word\n\n[ref]: http://x\n\n[ref]\n'),
    )
  })
  test('is read by where the words are, whatever the parser keeps no token for', () => {
    expect(anchored('[ref]: http://x\n[ref]: http://y ^d\n\n> quote\n\n[ref]\n')).toBe(
      renderMarkdown('[ref]: http://x\n[ref]: http://y\n\n> quote\n\n[ref]\n'),
    )
    expect(without(anchored('[r]: http://x\n[r]: http://y\n\n$$x$$ ^d\n'))).toBe(
      renderMarkdown('[r]: http://x\n[r]: http://y\n\n$$x$$\n'),
    )
  })
  test('draws the same page with its anchors off, in every order of these lines', () => {
    const lines = ['word', '- a', '> q', '[r]: http://x ^d', '$$x$$ ^e', '^own', '', 'more ^w']
    const named = lines.flatMap((one) =>
      lines.flatMap((two) => lines.map((three) => [one, two, three].join('\n') + '\n')),
    )
    const plain = (text: string) => text.replace(/[ \t]*\^\w+$/gm, '')
    const differ = named.filter((text) => tight(without(anchored(text))) !== tight(renderMarkdown(plain(text))))
    expect(differ).toEqual([])
  })
  test('is found in a note of CRLF lines as in any other', () => {
    const html = renderMarkdown('one ^a\r\n\r\ntwo ^b\r\n\r\nthree ^c', { blockAnchors: true })
    for (const id of ['a', 'b', 'c']) expect(html).toContain(`id="^${id}"`)
    expect(renderMarkdown('one\r\n\r\n<div>\r\nz ^z\r\n</div>\r\n', { blockAnchors: true })).not.toContain('id="^z"')
  })
  test('hides no script target from what holds them back', () => {
    for (const source of [
      'word <a href="java ^a\nscript:alert(1)">x</a>\n',
      'word <a href="java\uE0F0a\uE0F1script:alert(1)">x</a>\n',
      '<a href="java\uE0F0a\uE0F1script:alert(1)">x</a>\n',
    ]) {
      const html = renderMarkdown(source, { blockAnchors: true })
      expect(html, source).not.toMatch(/<a [^>]*href="java/)
    }
    expect(renderMarkdown('word <a href="https://x.dev/ ^a\nb">x</a>\n', { blockAnchors: true })).toContain(
      '<a href="https://x.dev/',
    )
  })
  test('takes a tag no further than the next one that opens', async () => {
    const { blockAnchorsDrawn } = await import('./links')
    expect(blockAnchorsDrawn('<div <a title="x">y</a>\n')).toBe('<div <a title="">y</a>\n')
  })
})
describe('a line with = or - under it', () => {
  test.each([
    ['text\n-', '<p>text<br>-</p>\n'],
    ['text\n=', '<p>text<br>=</p>\n'],
    ['text\n- item', '<p>text</p>\n<ul>\n<li>item</li>\n</ul>\n'],
    ['text\n---', '<p>text</p>\n<hr>\n'],
    ['> text\n> ---', '<blockquote>\n<p>text</p>\n<hr>\n</blockquote>\n'],
  ])('%j is never a heading', (source, html) => {
    expect(renderMarkdown(source)).toBe(html)
  })
  test('and a page of them draws no heading at all', () => {
    expect(renderMarkdown('One\n===\n\nTwo\n---\n')).not.toMatch(/<h\d/)
  })
})
describe('the widths a table keeps', () => {
  const table = (note: string) => `| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |${note}\n| 4 | 5 | 6 |\n`
  test('size its columns in reading as in the editor', () => {
    const html = renderMarkdown(table(' <!-- orden:widths 240,-,120 -->'))
    expect(html).toContain('<table><colgroup><col width="240"><col><col width="120"></colgroup>')
    expect(html).not.toContain('orden:widths')
    expect(html.match(/<td>/g)).toHaveLength(6)
  })
  test('are read from whichever row holds the note', () => {
    const html = renderMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 | <!-- orden:widths -,90 -->\n')
    expect(html).toContain('<colgroup><col><col width="90"></colgroup>')
  })
  test.each([
    ['none', ''],
    ['one of the wrong count', ' <!-- orden:widths 240,120 -->'],
    ['a broken one', ' <!-- orden:widths 240,abc,1e9 -->'],
    ['one of nothing but gaps', ' <!-- orden:widths -,-,- -->'],
    ['an empty one', ' <!-- orden:widths -->'],
  ])('with %s the table is drawn as ever', (_what, note) => {
    const html = renderMarkdown(table(note))
    expect(html).toBe(renderMarkdown(table('')))
    expect(html).not.toContain('colgroup')
  })
  test('a widths note outside a table row is a comment like any other', () => {
    expect(renderMarkdown('words <!-- orden:widths 240,120 --> more\n')).not.toContain('orden')
  })
  test('only the drawing keeps the note: plain words lose it like any comment', () => {
    const source = table(' <!-- orden:widths 240,-,120 -->')
    expect(withoutComments(source)).not.toContain('orden')
    expect(noteWithoutComments(source)).not.toContain('orden')
    expect(withoutComments(source)).toBe(table(' '))
  })
  test('one shown as code stays as written', () => {
    expect(renderMarkdown('```\n| 1 | 2 | <!-- orden:widths 90,- -->\n```\n')).toContain(
      '&lt;!-- orden:widths 90,- --&gt;',
    )
  })
})
test('a note written while Strict CommonMark was a setting renders every CommonMark block and span it has', () => {
  const html = renderMarkdown(
    [
      '# Title',
      '',
      'Some *emphasis*, **strong**, `code`, a [link](https://a.test) and ![a picture](a.png).',
      '',
      '> A quote',
      '',
      '- one',
      '- two',
      '',
      '1. first',
      '2. second',
      '',
      '```js',
      'let a = 1',
      '```',
      '',
      '    indented code',
      '',
      'A hard  ',
      'break and an \\*escape\\*.',
      '',
      '---',
      '',
      '## Two',
    ].join('\n'),
  )
  for (const part of [
    '>Title</h1>',
    '<em>emphasis</em>',
    '<strong>strong</strong>',
    '<code>code</code>',
    'href="https://a.test"',
    'alt="a picture"',
    '<blockquote>',
    '<li>one</li>',
    '<ol>',
    'let a = 1',
    'indented code',
    '<br',
    '*escape*',
    '<hr',
    '>Two</h2>',
  ])
    expect(html, part).toContain(part)
})
