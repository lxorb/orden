import katex from 'katex'
import { describe, expect, test } from 'vitest'
import { linearly } from '../../../scripts/growth'
import { loadFor } from './engines'
import { type FromHtmlOptions, htmlToMarkdown, NEVER, workDone } from './from-html'
import { renderMarkdown } from './index'
import { readTask } from './task-line'

type Row = [html: string, markdown: string, options?: FromHtmlOptions]
const drawn = (markdown: string) => renderMarkdown(markdown, { tagHref: (tag) => `#${tag}` })
const fenced = (code: string, language = '') => `\`\`\`${language}\n${code}\n\`\`\``
const table = (...rows: string[]) => `<table>${rows.map((row) => `<tr>${row}</tr>`).join('')}</table>`

describe('a page as markdown', () => {
  test.each<Row>([
    ['', ''],
    ['   \n  ', ''],
    ['<h2>Title</h2><p><strong>bold</strong> and <em>italic</em></p>', '## Title\n\n**bold** and *italic*'],
    ['<p>one</p><p></p><p></p><p>two</p>', 'one\n\ntwo'],
    ['<p>line one<br>line two</p>', 'line one  \nline two'],
    ['<h1>a<br>b</h1>', '# a b'],
    ['<p>a</p><hr><p>b</p>', 'a\n\n---\n\nb'],
    ['<blockquote><p>said</p></blockquote>', '> said'],
    ['<del>gone</del> <u>under</u>', '~~gone~~ <u>under</u>'],
    ['<p>x<sup>2</sup> and H<sub>2</sub>O</p>', 'x^2^ and H~2~O'],
    ['<p>a<sup>b^c</sup><sub>b~c</sub></p>', 'a^b\\^c^~b\\~c~'],
    ['<mark>kept</mark> <mark class="hljs-thing">kept</mark>', '==kept== ==kept=='],
    ['<mark class="tone-1">kept</mark>', '==\u{1F534} kept=='],
    ['<p><span aria-hidden="true">Kapitel</span> eins</p>', 'Kapitel eins'],
    ['<title>Tab</title><p>text</p><script>window.x = 1</script><style>p{}</style>', 'text'],
  ])('%j reads %j', (html, markdown) => {
    expect(htmlToMarkdown(html)).toBe(markdown)
  })
  test('refuses every element that is no words of the page', () => {
    const childless = ['head', 'meta', 'link', 'title', 'embed']
    for (const tag of NEVER.filter((one) => !childless.includes(one))) {
      expect(htmlToMarkdown(`<p>kept</p><${tag}>gone</${tag}>`), tag).toBe('kept')
    }
  })
})

describe('a link', () => {
  const app = { appTargets: true }
  const file = { fileTargets: true }
  test.each<Row>([
    ['<a href="https://x.dev">site</a>', '[site](https://x.dev)'],
    ['<a href="https://x.dev">site</a>', '[site](https://x.dev)', app],
    ['<a href="notes/plan.md">plan</a>', '[plan](notes/plan.md)', app],
    ['<a href="#later">later</a>', '[later](#later)', app],
    ['<a href="/notes/Plan.md">plan</a>', '[plan](/notes/Plan.md)'],
    ['<a href="mailto:a@b.dev">mail</a>', '[mail](mailto:a@b.dev)'],
    ['<a href="tel:+41000">ring</a>', '[ring](tel:+41000)'],
    ['<a href="applenotes:note/ideas">Ideas</a>', 'Ideas'],
    ['<a href="applenotes:note/ideas">Ideas</a>', '[Ideas](applenotes:note/ideas)', app],
    ['<a href="evernote:///view/1/s1/a/">Note</a>', '[Note](evernote:///view/1/s1/a/)', app],
    ['<a href="file:///a/Other.html">other</a>', 'other'],
    ['<a href="file:///a/Other.html">other</a>', '[other](file:///a/Other.html)', file],
    ['<p><a href="#idea" class="tag" target="_blank">#idea</a></p>', '#idea'],
    ['<a class="tag" href="https://x.dev/v1">v1.2 notes</a>', '[v1.2 notes](https://x.dev/v1)'],
    ['<p>said<sup><a href="https://x.dev#n1">[1]</a></sup></p>', 'said<sup>[\\[1\\]](https://x.dev#n1)</sup>'],
    ['<a href="https://u.co"><h2>t</h2></a>', '## [t](https://u.co)'],
    ['<a href="https://u.co"><div>x</div><div>y</div></a>', '[x](https://u.co)\n\n[y](https://u.co)'],
    ['<a href="https://u.co"><pre>code</pre><p>y</p></a>', `${fenced('code')}\n\n[y](https://u.co)`],
    ['<p>a <a href="https://u.co">b <b>c</b></a> d</p>', 'a [b **c**](https://u.co) d'],
    ['<a href="https://u.co"><ul><li><input type="checkbox"> x</li></ul></a>', '- [ ] [x](https://u.co)'],
  ])('%j reads %j with %o', (html, markdown, options) => {
    expect(htmlToMarkdown(html, options)).toBe(markdown)
  })
  test.each([
    'javascript:alert(1)',
    'vbscript:msgbox',
    'data:text/html,<b>hi',
    'blob:https://x.dev/abc',
    'java&#9;script:x',
  ])('never leads to code, whoever asks: %s', (address) => {
    for (const options of [{}, app, file]) {
      expect(htmlToMarkdown(`<a href="${address}">click</a>`, options)).toBe('click')
      expect(htmlToMarkdown(`<img src="${address}" alt="a">`, options)).toBe('')
    }
  })
  test.each<Row>([
    ['https://x.test/a\\)[click](https://evil.test)', '[t](https://x.test/a%5C%29[click]%28https://evil.test%29)'],
    ['https://x.test/a)[click](https://evil.test)', '[t](https://x.test/a%29[click]%28https://evil.test%29)'],
    ['https://x.test/File_(1).html', '[t](https://x.test/File_%281%29.html)'],
    ['https://x.test/a%20b.html', '[t](https://x.test/a%20b.html)'],
    ['https://x.test/ok" title="he said &quot;hi&quot;', '[t](https://x.test/ok "he said \\"hi\\"")'],
    ['https://x.test/ok" title="ends in a\\', '[t](https://x.test/ok "ends in a\\\\")'],
  ])('cannot write another through its address or title: %s', (address, markdown) => {
    expect(htmlToMarkdown(`<a href="${address}">t</a>`)).toBe(markdown)
  })
  test.each([
    ['https://a.test/](https://evil.test)[b', '[https://a.test/\\](https://evil.test)\\[b](https://x.test/ok)'],
    ['a\\](https://evil.test)[b', '[a\\\\\\](https://evil.test)\\[b](https://x.test/ok)'],
  ])('nor through its words: %s', (words, markdown) => {
    const link = htmlToMarkdown(`<a href="https://x.test/ok">${words}</a>`)
    expect(link).toBe(markdown)
    expect(renderMarkdown(link)).toBe(`<p><a href="https://x.test/ok">${words}</a></p>\n`)
  })
  test.each([
    'https://g.test/x/pkg/__init__.py',
    'https://a.test/~al/~bo',
    'https://a.test/x/_y_/z',
    'https://a.test/?a=$x$',
  ])('whose words are its address is drawn as its characters: %s', (address) => {
    const link = htmlToMarkdown(`<p><a href="${address}">${address}</a></p>`)
    expect(renderMarkdown(link)).toBe(`<p><a class="url" href="${address}">${address}</a></p>\n`)
  })
})

describe('a picture', () => {
  test.each<Row>([
    ['<img src="a.png" alt="alt">', '![alt](a.png)'],
    ['<img src="data:image/png;base64,AAA" alt="a">', '![a](data:image/png;base64,AAA)'],
    ['<img src="data:image/svg+xml,<svg onload=x>" alt="a">', ''],
    ['<img src="data:image/svg+xml,<svg>" alt="a">', '', { fileTargets: true }],
    ['<img src="applenotes:note/ideas" alt="a">', '', { appTargets: true }],
    ['<p>before<img alt="none">after</p>', 'beforeafter'],
    ['<img src="file:///a/photo.png">', ''],
    ['<img src="file:///a/photo.png">', '![](file:///a/photo.png)', { fileTargets: true }],
    ['<img src="a.png" alt="a [b] c">', '![a \\[b\\] c](a.png)'],
    ['<img src="ok.png" alt="a\\](https://evil.test/b.png)![b">', '![a\\\\\\](https://evil.test/b.png)!\\[b](ok.png)'],
    ['<img alt="a" src="a.png)![](https://evil.test/b.png">', '![a](a.png%29![]%28https://evil.test/b.png)'],
    ['<img alt="a" src="a.png\\)![](https://evil.test/b.png">', '![a](a.png%5C%29![]%28https://evil.test/b.png)'],
    ['<img alt="a" src="x)<img src=q onerror=alert(1)>">', '![a](x%29%3Cimg%20src=q%20onerror=alert%281%29%3E)'],
    ['<img alt="a" src="File_(1).png">', '![a](File_%281%29.png)'],
    ['<img alt="a" src="my picture.png">', '![a](my%20picture.png)'],
    ['<img alt="a" src="a%20b.png">', '![a](a%20b.png)'],
    ['<img alt="a" src="a&#9;b.png">', '![a](a%09b.png)'],
    ['<img alt="a" src="a.png">', '![a](one%20two.png)', { image: () => 'one two.png' }],
    ['<img alt="a" src="a.png" title="he said &quot;hi&quot;) ![](b.png">', '![a](a.png)'],
  ])('%j reads %j with %o', (html, markdown, options) => {
    expect(htmlToMarkdown(html, options)).toBe(markdown)
  })
  test('is what the caller says, asked for one by one', () => {
    const seen: string[] = []
    const image = (source: string) => `orden:${seen.push(source) - 1}`
    expect(htmlToMarkdown('<img src="a.png" alt="one"><img src="b.png" alt="two">', { image })).toBe(
      '![one](orden:0)![two](orden:1)',
    )
    expect(seen).toEqual(['a.png', 'b.png'])
  })
  test.each(['p]q', 'p\\'])('in a link stays one, whatever its words: %s', (alt) => {
    const html = renderMarkdown(
      htmlToMarkdown(`<a href="https://u.co"><img src="https://u.co/a.png" alt="${alt}"></a>`),
    )
    expect(html).toContain('<img')
    expect(html).not.toContain('](')
  })
  test('that moves, a recording or an embedded file is a link for the caller that keeps them', () => {
    const html = [
      '<p>Before</p>',
      '<video src="media/clip.mp4" controls>No player</video>',
      '<audio controls><source src="media/Voice%20memo.m4a"></audio>',
      '<embed src="media/paper.pdf">',
      '<object data="media/sheet.pdf"></object>',
      '<iframe src="media/page.html"></iframe>',
      '<video src="javascript:alert(1)"></video>',
    ].join('')
    expect(htmlToMarkdown(html)).toBe('Before')
    expect(htmlToMarkdown(html, { mediaLinks: true }).split('\n\n')).toEqual([
      'Before',
      '[clip.mp4](media/clip.mp4)',
      '[Voice memo.m4a](media/Voice%20memo.m4a)',
      '[paper.pdf](media/paper.pdf)',
      '[sheet.pdf](media/sheet.pdf)',
      '[page.html](media/page.html)',
    ])
    const hostile = '<video src="media/%3Cstyle%3E*%7Bdisplay:none%7D%3C%2Fstyle%3E%0A%0A%23 x.mp4"></video>'
    expect(htmlToMarkdown(hostile, { mediaLinks: true })).toMatch(/^\[(?:[^<\n]|\\<)*\]\(media\/[^\n]*\)$/)
  })
})

describe('words that look like markdown', () => {
  test.each([
    ['See https://x.test/~bob/ and https://x.test/page#:~:text=hi here', undefined],
    ['if a==b or c==d then', 'if a=\\=b or c=\\=d then'],
    ['printf("%%d") and printf("%%s")', 'printf("%\\%d") and printf("%\\%s")'],
    ['Tickets cost $5-$10 each', 'Tickets cost \\$5-\\$10 each'],
    ['It takes ~5 min or ~10 min.', 'It takes \\~5 min or \\~10 min.'],
    ['2^10 and 3^4', '2\\^10 and 3\\^4'],
    ['~~kept~~ and a ~ b', '\\~\\~kept\\~\\~ and a ~ b'],
    ['+ Lesen', '\\+ Lesen'],
    ['# 1 der Liste', '\\# 1 der Liste'],
    ['> sagte sie', '\\> sagte sie'],
    ['*.md to *.txt', '\\*.md to \\*.txt'],
    ['the _config_ file', 'the \\_config\\_ file'],
    ['a <img src=q onerror=alert(1)> b', 'a \\<img src=q onerror=alert(1)> b'],
    ['<script>alert(1)</script>', '\\<script>alert(1)\\</script>'],
    ['**<img src=q onerror=alert(1)>**', '\\*\\*\\<img src=q onerror=alert(1)>\\*\\*'],
    ['**[a](javascript:alert(1))**', '\\*\\*\\[a\\](javascript:alert(1))\\*\\*'],
    ['1 < 2 and 3 > 2', undefined],
    ['2 * 3 = 6', undefined],
    ['C:\\Users\\me\\notes', undefined],
    ['plt.savefig("./cx_out/pic.png")', undefined],
  ])('are drawn as the words they were: %s', (words, markdown = words) => {
    const shown = words.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    const written = htmlToMarkdown(`<p>${shown}</p>`)
    expect(written).toBe(markdown)
    expect(renderMarkdown(written).replace(/<a class="url"[^>]*>|<\/a>/g, '')).toBe(`<p>${shown}</p>\n`)
  })
  test.each(['dann **kurz** hier', 'ganz __fett__ gesagt', 'run `npm run dev` first'])(
    'and mean it in pairs are kept: %s',
    (words) => {
      expect(htmlToMarkdown(`<p>${words}</p>`)).toBe(words)
    },
  )
  test('an escape right after an address stays out of its link', () => {
    const page = htmlToMarkdown('<p>(see https://a.test/a_b_) and *https://a.test/x*</p>')
    expect(renderMarkdown(page)).toBe(
      '<p>(see <a class="url" href="https://a.test/a_b">https://a.test/a_b</a>_) and ' +
        '*<a class="url" href="https://a.test/x">https://a.test/x</a>*</p>\n',
    )
  })
})

describe('code', () => {
  test.each<Row>([
    ['<p>the <code>id</code> field</p>', 'the `id` field'],
    ['<pre><code class="language-ts">let x = 1</code></pre>', fenced('let x = 1', 'ts')],
    ['<pre class="language-go"><code>x</code></pre>', fenced('x', 'go')],
    ['<pre><code class="lang-py">x</code></pre>', fenced('x', 'py')],
    ['<pre data-language="js" class="shiki"><code>x</code></pre>', fenced('x', 'js')],
    ['<pre><code data-lang="rust">x</code></pre>', fenced('x', 'rust')],
    ['<pre data-language="" class="language-c++"><code>x</code></pre>', fenced('x', 'c++')],
    ['<pre data-language="query"><code>path:Salary</code></pre>', fenced('path:Salary')],
    ['<pre class="language-ai"><code>x</code></pre>', fenced('x')],
    ['<pre data-lang="QUERY"><code>x</code></pre>', fenced('x')],
    ['<pre class="language-x&quot;&gt;&lt;img src=x&gt;"><code>x</code></pre>', fenced('x')],
    [`<pre data-language="${'a'.repeat(25)}"><code>x</code></pre>`, fenced('x')],
    ['<pre>  indented\n  lines</pre>', fenced('  indented\n  lines')],
    ['<pre><code>&lt;img src=q&gt;</code></pre>', fenced('<img src=q>')],
    ['<pre><code>a ``` b</code></pre>', '````\na ``` b\n````'],
    ['<pre>  </pre>', ''],
    ['<pre><span>a</span><br><span>  b</span><br></pre>', fenced('a\n  b')],
    ['<pre>a\nb<!-- c --><br>d</pre>', fenced('a\nb\nd')],
    [
      '<p>before</p><pre><code>one  \n\n\n\ntwo\t\n   \nthree</code></pre><p>after</p>',
      `before\n\n${fenced('one  \n\n\n\ntwo\t\n   \nthree')}\n\nafter`,
    ],
  ])('%j reads %j', (html, markdown) => {
    expect(htmlToMarkdown(html)).toBe(markdown)
  })
})

describe('a list', () => {
  test.each<Row>([
    ['<ul><li>one<ul><li>under</li></ul></li></ul>', '- one\n  - under'],
    ['<ol start="3"><li>three</li><li>four</li></ol>', '3. three\n4. four'],
    ['<ul><li>a</li><ul><li>b</li></ul><li>c</li></ul>', '- a\n  - b\n- c'],
    ['<ol><li>a</li><ol><li>b</li></ol><li>c</li></ol>', '1. a\n   1. b\n2. c'],
    ['<ul><li><input type="checkbox" checked>done</li></ul>', '- [x] done'],
    ['<ul><li><input type="checkbox"> use <code>a::b</code> on <code>#b</code></li></ul>', '- [ ] use `a::b` on `#b`'],
  ])('%j reads %j', (html, markdown) => {
    expect(htmlToMarkdown(html)).toBe(markdown)
  })
  test('whose items hold paragraphs keeps its boxes', () => {
    const item = (box: string) => `<li><p><input type="checkbox"${box}> x</p></li>`
    expect(htmlToMarkdown(`<ul>${item('')}${item(' checked')}</ul>`)).toMatch(/^- \[ \] x\n+- \[x\] x$/u)
  })
  test('of five thousand items is numbered without a pass each', () => {
    workDone()
    const items = Array.from({ length: 5000 }, (_, at) => `<li>item ${at}</li>`)
    expect(
      htmlToMarkdown(`<ol>${items.join('')}</ol>`)
        .split('\n')
        .at(-1),
    ).toBe('5000. item 4999')
    expect(workDone()).toEqual({ lists: 1, items: 5000, walked: 5000 })
  })
  test('of tasks keeps what Orden drew, and reads no fields off a page that means none', () => {
    const source = [
      '- [ ] Pay rent #home 📅 2026-11-01',
      '- [x] Call [due:: 2026-10-01] ⏫',
      '- [ ] Keep \\[a:: b\\](see) it',
    ]
    const lines = htmlToMarkdown(drawn(source.join('\n'))).split('\n')
    const said = (line: string | undefined) => {
      const { tags, due, priority, fields } = readTask(line ?? '') ?? {}
      return { tags, due, priority, fields }
    }
    expect(lines.map(said)).toEqual(source.map(said))
    const html = '<ul><li><input type="checkbox">task 📅 2026-11-01 ⏫ 🔁 every week #tag [due:: 2026-01-01]</li></ul>'
    const plain = readTask(htmlToMarkdown(html, { plainTasks: true }).trim())
    expect(plain).toMatchObject({ tags: [], fields: {}, priority: readTask('- [ ] task')?.priority })
    expect([plain?.due, plain?.recurrence]).toEqual([undefined, undefined])
  })
})

describe('a table', () => {
  const headed = '| H |\n| --- |\n| c |'
  test.each<Row>([
    ['<table><thead><tr><th>H</th></tr></thead><tbody><tr><td>c</td></tr></tbody></table>', headed],
    [table('<th>H</th>', '<td>c</td>'), headed],
    ['<table><tbody><tr><th>H</th></tr><tr><td>c</td></tr></tbody></table>', headed],
    ['<table><thead></thead><tbody><tr><th>H</th></tr><tr><td>c</td></tr></tbody></table>', headed],
    ['<table><thead><tr><th>H</th></tr><tr><th>I</th></tr></thead></table>', '| H |\n| --- |\n| I |'],
    [table('<td>1</td><td>2</td>', '<td>3</td><td>4</td>'), '|  |  |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |'],
    [table('<td><p>one</p><p>two</p></td><td>a | b</td>'), '|  |  |\n| --- | --- |\n| one two | a \\| b |'],
    [
      '<table><tbody></tbody><tbody><tr><th>Col</th></tr><tr><td>c<img src="b.png" onerror="run()"></td></tr></tbody></table>',
      '|  |\n| --- |\n| Col |\n| c![](b.png) |',
    ],
    [table('<th colspan="2">a</th>', '<td>1</td><td>2</td>'), '| a |  |\n| --- | --- |\n| 1 | 2 |'],
    [table('<td colspan="2">a</td>', '<td>1</td><td>2</td>'), '|  |  |\n| --- | --- |\n| a |  |\n| 1 | 2 |'],
    [table('<th colspan="0">a</th>'), '| a |\n| --- |'],
    [
      table('<th>a</th><th>b</th>', '<td rowspan="2">1</td><td>2</td>', '<td>3</td>', '<td>4</td><td>5</td>'),
      '| a | b |\n| --- | --- |\n| 1 | 2 |\n|  | 3 |\n| 4 | 5 |',
    ],
  ])('%j reads %j', (html, markdown) => {
    expect(htmlToMarkdown(html)).toBe(markdown)
  })
  test('of one cell keeps none of the page’s markup', () => {
    expect(htmlToMarkdown(table('<td onmouseover="run()"><img src="x" onerror="run()"></td>'))).toBe('![](x)')
  })
})

describe('a formula', () => {
  const math = (tex: string) => `<math alttext="${tex}"><mi>x</mi></math>`
  test.each<Row>([
    [
      '<p>the <math><annotation encoding="application/x-tex">e^{i\\pi}+1=0</annotation></math> where</p>',
      'the $e^{i\\pi}+1=0$ where',
    ],
    [`<p>a ${math('x^2')} b</p>`, 'a $x^2$ b'],
    [`<p>words</p><p>${math('x=1')}</p><p>after</p>`, 'words\n\n$$\nx=1\n$$\n\nafter'],
    [`<h2>${math('x=1')}</h2>`, '## $x=1$'],
    [`<p>$5 for ${math('x^2')} or $10</p>`, '\\$5 for $x^2$ or \\$10'],
    [`<p>a ${math('x=$5')} b</p>`, 'a $x=\\$5$ b'],
    [`<p>a ${math('x=\\$5')} b</p>`, 'a $x=\\$5$ b'],
    [`<p>a ${math('x<y')} b</p>`, 'a $x\\lt y$ b'],
    ['<p>a <math><mi>x</mi></math> b</p>', 'a x b'],
    [`<p>the square ${katex.renderToString('x^2')} of it</p>`, 'the square $x^2$ of it'],
    [`<p>a</p><div>${katex.renderToString('x^2', { displayMode: true })}</div><p>b</p>`, 'a\n\n$$\nx^2\n$$\n\nb'],
  ])('%j reads %j', (html, markdown) => {
    expect(htmlToMarkdown(html)).toBe(markdown)
  })
  test('cannot hold a tag', () => {
    const markdown = htmlToMarkdown(`<p>see ${math('<a href=javascript:run()>click</a> \\')} ok</p>`)
    expect(markdown).toContain('\\lt ')
    expect(markdown).not.toContain('<')
  })
  test('this app drew pastes back as itself', async () => {
    for (const note of [
      'the square $x^2$ of it',
      '$$\nB_r(x) := \\left\\{ y \\;\\middle|\\; \\|x\\| \\lt r \\right\\}\n$$',
    ]) {
      await loadFor(note)
      expect(htmlToMarkdown(renderMarkdown(note))).toBe(note)
    }
  })
})

describe('marks', () => {
  const docs = (inner: string) =>
    `<meta charset="utf-8"><b style="font-weight:normal" id="docs-internal-guid-1">${inner}</b>`
  const bold = (words: string) => `<span style="font-weight:700">${words}</span>`
  test.each<Row>([
    [docs('<p dir="ltr"><span>one</span></p><p><span>two</span></p>'), 'one\n\ntwo'],
    [docs('<span>just words</span>'), 'just words'],
    [
      docs(`<p>${bold('B')} <span style="font-style:italic">I</span> <span style="font-weight:400">n</span></p>`),
      '**B** *I* n',
    ],
    [docs('<p><span style="font-weight:700;font-style:italic">both </span>x</p>'), '***both*** x'],
    [`<h2>${bold('t')}</h2>`, '## t'],
    [`<code>${bold('t')}</code>`, '`t`'],
    ['<strong><p>a</p><p>b</p></strong>', 'a\n\nb'],
    ['<em><div>a</div></em>', 'a'],
    ['<p><b>"x"</b> y</p>', '**"x"** y'],
    ['<p><b>"x"</b>y</p>', '"**x**"y'],
    ['<p>y<i>"x"</i></p>', 'y"*x*"'],
    ['<p><b>x</b>y</p>', '**x**y'],
    ['<p><b>foo</b><b>bar</b></p>', '**foobar**'],
    [`<p>${bold('foo')}${bold('bar')} x</p>`, '**foobar** x'],
    ['<p><b>foo</b> <b>bar</b></p>', '**foo** **bar**'],
    ['<p><b>a<br></b>b</p>', '**a**  \nb'],
    ['<p><b>a<br><br>b</b></p>', '**a**  \n\n**b**'],
    ['<p>a <strike>b</strike> <code>c <b>d</b></code></p>', 'a ~~b~~ `c d`'],
    ['<p>a<b><u>!</u>b</b></p>', 'a<u>!</u>b'],
    ['<p><code>a <u>b</u> <mark>c</mark> <a href="https://x.dev">d</a><code>e</code></code></p>', '`a b c de`'],
  ])('%j reads %j', (html, markdown) => {
    expect(htmlToMarkdown(html)).toBe(markdown)
  })
  test('are never shown as words, whatever they touch', () => {
    const edges = ['', 'a', '😀', '"', ' ']
    const saying = (html: string) =>
      html
        .replace(/<[^>]*>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/\s/g, '')
    for (const [open, close] of [
      ['<i>', '</i>'],
      ['<b>', '</b>'],
      ['<s>', '</s>'],
      ['<sup>', '</sup>'],
      ['<mark>', '</mark>'],
      ['<mark class="tone-1">', '</mark>'],
      ['<b><i>', '</i></b>'],
    ])
      for (const before of edges)
        for (const after of edges)
          for (const words of ['-', 'a<br>', '"a', 'a"', '"a"', 'a b', `a${close}${open}b`, 'a<s>"b"</s>']) {
            const html = `<p>x${before}${open}${words}${close}${after}<b>y</b></p>`
            expect(saying(renderMarkdown(htmlToMarkdown(html))), html).toBe(saying(html))
          }
  })
  test('and the words beside them are read back as the page showed them', () => {
    const saying = (html: string) =>
      html
        .replace(/<[^>]*>|\s/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
    const said = ['a', '!', '&lt;', '[', ']', ':', '/em&gt;', '(b)', '\\', '`', 'https://a.b/']
    const wraps = ['<u>', '<mark>', '<sup>', '<code>', '<a href="https://u.co/">', '<a href="https://u.co/"><br><br>']
    const pieces = said.flatMap((words) => [
      words,
      ...wraps.map((open) => `${open}${words}</${/\w+/.exec(open)?.[0] ?? ''}>`),
    ])
    for (const one of pieces)
      for (const next of pieces) {
        const html = `<p>x${one}${next}</p>`
        expect(saying(renderMarkdown(htmlToMarkdown(html))), html).toBe(saying(html))
      }
  })
})

describe('a form', () => {
  const results = Array.from({ length: 12 }, (_, at) => `<li>Result ${at} about something</li>`).join('')
  test.each([
    ['<label>Mail</label><input><select><option>a</option></select>', ''],
    ['<p>Sign in to read more</p><label>Email</label><input type="email"><a href="/x">Forgot your password?</a>', ''],
    ['<p>Subscribe to our newsletter for the latest news and offers.</p><input type="email"><button>Go</button>', ''],
    ['<h3>Leave a Reply</h3><p>Required fields are marked.</p><textarea></textarea><label>Name</label><input>', ''],
    ['<p>body</p><button>Send</button>', 'body'],
    ['<input type="hidden"><p>body</p>', 'body'],
    [`<input type="search"><ul>${results}</ul>`, 'Result 11 about something'],
  ])('is words of the page only where it says more than it asks: %s', (form, words) => {
    const said = htmlToMarkdown(`<p>intro</p><form>${form}</form>`)
    if (words) expect(said).toContain(words)
    else expect(said).toBe('intro')
    expect(said).not.toContain('Send')
  })
})

describe('what was markdown before it was drawn', () => {
  test.each([
    'Filed #work/orden and #reading',
    '> [!note] Title\n> body of the callout',
    '> [!tip]- Folded away\n> hidden words',
    '> [!warning]+\n> open by default',
    '> [!note]\n> - one\n> - two\n>\n> a paragraph',
    '> [!quote] A *literal* title\n> body',
    '> [!note] Outer\n> > [!tip] Inner\n> > inner body',
    'A mark[^1] and another[^two].\n\n[^1]: The note.\n[^two]: Second **bold**.',
    'Term\n: Definition\n\nOther\n: First\n: Second',
  ])('comes back from Orden as it was written: %s', (markdown) => {
    expect(htmlToMarkdown(drawn(markdown))).toBe(markdown)
  })
  test('comes back from GitHub: an alert, and footnotes without the heading and the way back', () => {
    const alert =
      '<div class="markdown-alert markdown-alert-warning" dir="auto"><p class="markdown-alert-title" dir="auto"><svg class="octicon"><path d="M0"></path></svg>Warning</p><p dir="auto">Careful here.</p></div>'
    expect(htmlToMarkdown(alert)).toBe('> [!warning]\n> Careful here.')
    const footnotes = `<p>Text<sup><a href="#user-content-fn-note-1" id="user-content-fnref-note-1" data-footnote-ref="" aria-describedby="footnote-label">1</a></sup>.</p>
<section data-footnotes="" class="footnotes"><h2 id="footnote-label" class="sr-only" dir="auto">Footnotes</h2>
<ol dir="auto"><li id="user-content-fn-note-1"><p dir="auto">The words. <a href="#user-content-fnref-note-1" data-footnote-backref="" aria-label="Back to reference 1" class="data-footnote-backref">↩</a></p></li></ol></section>`
    expect(htmlToMarkdown(footnotes)).toBe('Text[^note-1].\n\n[^note-1]: The words.')
    expect(htmlToMarkdown('<p>x<sup><a href="#top">up</a></sup></p>')).toBe('x<sup>[up](#top)</sup>')
  })
})

test.each([
  ['marks', (count: number) => `<p>${Array.from({ length: count }, (_, at) => `<b>w${at}</b> `).join('')}</p>`, ' '],
  ['paragraphs', (count: number) => Array.from({ length: count }, (_, at) => `<p>p${at}</p>\n`).join(''), '\n\n'],
])(
  'a paste of thousands of %s is read in time that grows with its length',
  (_, html, between) => {
    expect(linearly((count) => htmlToMarkdown(html(count)), 8_000).split(between)).toHaveLength(8_000)
  },
  60_000,
)
