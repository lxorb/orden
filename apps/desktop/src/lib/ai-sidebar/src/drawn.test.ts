import { loadMaths } from '@orden/markdown/engines'
import { TexDelimiters } from '@orden/markdown/streamed'
import { beforeAll, describe, expect, it, test, vi } from 'vitest'
import { notePicture } from '../../link-index/src/api'
import { assetPath } from '../../platform/src/api'
import { answerHtml, inLineGroups, LINES_A_GROUP, withCodeBars } from './drawn'

describe('withCodeBars', () => {
  it('puts a bar with the language and a copy button over a fenced block', () => {
    const html = answerHtml('```ts\nlet a = 1\n```', { copy: 'Copy code' })
    expect(html).toContain('<div class="code" style="--lines: 1"><div class="code-bar"><span>ts</span>')
    expect(html).toContain('title="Copy code"')
    expect(html).toMatch(/<pre><code class="language-ts">[\s\S]*let[\s\S]*<\/code><\/pre><\/div>/)
  })
  it('escapes the label it is handed', () => {
    expect(withCodeBars('<pre><code>x</code></pre>', 'a"b')).toContain('title="a&quot;b"')
  })
  it('tells a finished block its lines, and leaves a streaming one unsized, so each new line patches it in place', () => {
    const block = '```\none\ntwo\n```'
    expect(answerHtml(block, { copy: 'Copy code' })).toContain('<div class="code" style="--lines: 2">')
    expect(answerHtml(block, { copy: 'Copy code', live: true })).toContain('<div class="code"><div class="code-bar">')
  })
})
describe('an answer, drawn as a note is', () => {
  beforeAll(async () => {
    await loadMaths()
  })
  const INLINE = /class="math-inline"[^>]*><span class="katex"/
  const BLOCK = /class="math-block"[^>]*><span class="katex-display"/
  const CONSTRUCTS: [string, string, RegExp][] = [
    ['inline maths in dollars', 'So $x^2$ is.', INLINE],
    ['inline maths in LaTeX’s spelling', 'So \\(x^2\\) is.', INLINE],
    ['display maths in dollars', '$$\n\\frac{1}{2}\n$$', BLOCK],
    ['display maths in LaTeX’s spelling', '\\[\n\\frac{1}{2}\n\\]', BLOCK],
    ['display maths on one line', '\\[ \\frac{1}{2} \\]', BLOCK],
    ['a heading', '## Part', /<h2>Part<\/h2>/],
    ['a list', '- one\n- two', /<ul>\n<li>one<\/li>\n<li>two<\/li>/],
    ['a numbered list', '1. one\n2. two', /<ol>\n<li>one<\/li>/],
    ['a task list', '- [x] done\n- [ ] open', /<li class="task-list-item"><input[^>]*checked/],
    ['a table', '| a | b |\n|---|---|\n| 1 | 2 |', /<table>[\s\S]*<td>1<\/td>/],
    ['a quote', '> quoted', /<blockquote>\n<p>quoted<\/p>/],
    ['a link', '[it](https://example.com)', /<a href="https:\/\/example.com">it<\/a>/],
    ['a footnote', 'Said[^1].\n\n[^1]: Where.', /class="footnotes"[\s\S]*id="fn-1"/],
    ['a callout', '> [!note]\n> Mind it.', /callout/],
  ]
  test.each(CONSTRUCTS)('%s, while it arrives and once it is there', (_, markdown, drawn) => {
    const spelling = new TexDelimiters()
    let arrived = ''
    for (const one of markdown) {
      arrived += spelling.push(one)
      const html = answerHtml(arrived, { live: true })
      expect(html.replace(/<code[\s\S]*?<\/code>|data-tex="[^"]*"/g, '')).not.toMatch(/\$\$|\\\[|\\\(/)
    }
    arrived += spelling.end()
    expect(answerHtml(arrived, { live: true })).toMatch(drawn)
    expect(answerHtml(arrived, { live: true })).toBe(answerHtml(markdown))
  })
  test('a code block is coloured as a note’s is, once its grammar has landed', async () => {
    const markdown = '```js\nconst a = "x"\n```'
    await vi.waitFor(() => expect(answerHtml(markdown)).toContain('class="hl-keyword"'), {
      timeout: 20000,
    })
    expect(answerHtml(markdown, { copy: 'Copy code' })).toContain('<div class="code-bar">')
  })
  test('an unclosed fence is code to the end while it arrives', () => {
    const html = answerHtml('Look:\n\n```py\nprint(1)\n$x$', { live: true })
    expect(html).toContain('<code class="language-py">')
    expect(html).not.toContain('math-inline')
  })
  test('a picture of the reader’s own is drawn, one from elsewhere is held until asked', () => {
    expect(answerHtml('![a dot](data:image/png;base64,AAAA)')).toContain(
      '<img src="data:image/png;base64,AAAA" alt="a dot">',
    )
    const address = 'https://e.com/c.png?w=1&h=2'
    const held = answerHtml(`![a cat](${address})`)
    expect(held).not.toContain('<img')
    expect(held).toContain('class="orden-press picture-held" data-picture="https://e.com/c.png?w=1&amp;h=2"')
    expect(held).toContain('<span class="orden-one-line">a cat</span>')
    const shown = answerHtml(`![a cat](${address})`, { shown: new Set([address]) })
    expect(shown).toContain('<img src="https://e.com/c.png?w=1&amp;h=2" alt="a cat">')
  })
  test.each([
    '![x](https:/evil.example/p.png?d=secret)',
    '![x](https:evil.example/p.png?d=secret)',
    '![x](HTTPS:/evil.example/p.png?d=secret)',
    '![x](//evil.example/p.png?d=secret)',
    '![x](http:evil.example/p.png?d=secret)',
    '![x](http:/evil.example/p.png?d=secret)',
    '![x](HTTP:evil.example/p.png?d=secret)',
    '<img src="https:evil.example/p.png?d=secret" alt="x">',
    '<img src="https&colon;//evil.example/x.png" alt="x">',
    '![x](https%3A%2F%2Fevil.example/a.png)',
    '![x](%68ttps://evil.example/a.png)',
    '![x](%2F%2Fevil.example/a.png)',
    '![x](%5C%5Cevil.example/a.png)',
    '![x](/%5Cevil.example/a.png)',
    '![x](%20https:/evil.example/a.png)',
    '![[https:evil.example/a.png]]',
    '![x](../../../../net/evil.example/a.png)',
    '![x](asset%3A//localhost/etc/a.png)',
  ])('a picture that is here is only ever a file of this computer: %s', (markdown) => {
    for (const from of ['', '/notes/Home/Plan.md']) {
      const drawn = /<img\b[^>]*src="([^"]*)"/.exec(answerHtml(markdown, { from }))?.[1] ?? ''
      const path = drawn && assetPath(drawn)
      expect(path === '' || path?.startsWith('/notes/Home/'), drawn).toBe(true)
    }
  })
  test('a held picture names the address it loads once it is pressed, however it was written', () => {
    const address = 'https://e.com/c.png'
    const markdown = '![](https%3A%2F%2Fe.com/c.png)'
    const held = answerHtml(markdown)
    expect(held).toContain(`data-picture="${address}" title="${address}"`)
    expect(held).toContain('<span class="orden-one-line">e.com</span>')
    expect(answerHtml(markdown, { shown: new Set([address]) })).toContain(`<img src="${address}"`)
  })
  test('a picture named from the note it answers about is the file of that name, an ampersand in it too', () => {
    const from = '/notes/Home/Plan.md'
    expect(answerHtml('![a](/pics/a.png)')).toContain('<img')
    const src = /src="([^"]*)"/.exec(answerHtml('![a](a&b.png)', { from }))?.[1] ?? ''
    expect(src).toBe(notePicture('a&b.png', from, '').replace(/&/g, '&amp;'))
    expect(answerHtml('![[Q&A board.png]]', { from })).toContain('<img')
  })
  test('raw HTML the model wrote is its characters, and frames are taken out', () => {
    const html = answerHtml('<b>bold</b>\n\n<iframe src="https://example.com"></iframe>')
    expect(html).not.toContain('<b>')
    expect(html).not.toContain('<iframe')
  })
})
describe('a long block of code while it arrives', () => {
  const lines = (count: number) => Array.from({ length: count }, (_, at) => `line ${at} & more`).join('\n')
  test('is drawn in groups of lines, so a line more touches only the last group', () => {
    const html = answerHtml(`\`\`\`\n${lines(LINES_A_GROUP * 2 + 3)}`, { live: true })
    expect(html.match(/<span class="code-lines">/g)).toHaveLength(3)
    expect(html.replace(/<\/?span[^>]*>/g, '')).toBe(answerHtml(`\`\`\`\n${lines(LINES_A_GROUP * 2 + 3)}\n\`\`\``))
  })
  test('is one piece while it is short, and once it has arrived', () => {
    expect(answerHtml(`\`\`\`\n${lines(LINES_A_GROUP - 1)}`, { live: true })).not.toContain('code-lines')
    expect(answerHtml(`\`\`\`\n${lines(LINES_A_GROUP * 3)}\n\`\`\``)).not.toContain('code-lines')
  })
  test('closes a token that runs across groups and opens it again after', () => {
    const comment = `<span class="hl-comment">/*${'\n'.repeat(LINES_A_GROUP + 4)}*/</span>`
    const code = `<pre><code>a\n${comment}\n</code></pre>`
    const grouped = inLineGroups(code)
    const [first = '', second = ''] = grouped.split('<span class="code-lines">').slice(1)
    expect(first.endsWith('</span></span>')).toBe(true)
    expect(second.startsWith('<span class="hl-comment">')).toBe(true)
    expect(grouped.replace(/<[^>]+>/g, '')).toBe(code.replace(/<[^>]+>/g, ''))
  })
})
test('subscript and superscript come out as such whichever way the model writes them (#2088)', () => {
  expect(answerHtml('P<sub>diast</sub> and P~syst~ and x^2^')).toContain(
    'P<sub>diast</sub> and P<sub>syst</sub> and x<sup>2</sup>',
  )
})
