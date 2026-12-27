// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import { renderMarkdown } from './index'

const OPENERS = [
  '<kbd>',
  '<pre>',
  '<code>',
  '<script>',
  '<KBD>',
  '<pre x="y">',
  '</kbd>',
  '<a href="https://x.dev">',
  '<textarea>',
  '<title>',
  '<xmp>',
  '<noscript>',
  '<iframe>',
  '<iframe src="https://x.dev">',
  '<svg>',
  '<math>',
  '<style>',
  '<![CDATA[',
  '<!-- ',
  '<!x ',
  '<?x ',
  '<kbd',
  '',
]
const PAYLOADS = [
  '<img src=x onerror=alert(1) "">',
  '<a href="javascript:alert(1)" ">x</a>',
  '<script src=/assets/x.js "">',
  '<iframe src=x "">',
  '<style x=y "">a{color:red}</style>',
  '<input "">',
  '<svg onload=alert(1) "">',
  '<math href="javascript:alert(1)" "">',
  '<textarea "">',
  '<form action=x ""><button "">go</button>',
  '<meta http-equiv=refresh content=0 "">',
  '<link rel=stylesheet href=x "">',
  '<img src=x onerror=alert(1) ',
  '<base href=x ',
  ']]><img src=x onerror=alert(1)>',
  '--><img src=x onerror=alert(1)>',
]
const PLACES: ((words: string) => string)[] = [
  (words) => `x ${words}\n`,
  (words) => `# x ${words}\n`,
  (words) => `- x ${words}\n- y\n`,
  (words) => `- [ ] x ${words}\n`,
  (words) => `> x ${words}\n`,
  (words) => `> [!note] x ${words}\n> y\n`,
  (words) => `| a |\n| - |\n| x ${words} |\n`,
  (words) => `*x ${words}*\n`,
  (words) => `==x ${words}==\n`,
  (words) => `[x ${words}](https://x.dev)\n`,
  (words) => `![x ${words}](https://x.dev/a.png)\n`,
  (words) => `[[x ${words}]]\n`,
  (words) => `a[^1]\n\n[^1]: x ${words}\n`,
  (words) => `Term\n: x ${words}\n`,
  (words) => `HTML ${words}\n\n*[HTML]: x ${words}\n`,
  (words) => `---\ncover: ${words}\n---\nx ${words}\n`,
  (words) => `x\n${words}\n`,
  (words) => `${words}\n`,
]
const OPTIONS = [
  { escapeHtml: true },
  { escapeHtml: true, blockAnchors: true },
  { escapeHtml: true, toc: true, footnotes: true, cover: true },
]
const OURS = new Set(
  (
    'A ABBR ASIDE B BLOCKQUOTE BR BUTTON CODE COL DD DEL DIV DL DT EM FIGCAPTION FIGURE H1 H2 H3 H4 H5 ' +
    'H6 HR I IMG INPUT LI MARK NAV OL P PRE SECTION SPAN STRONG SUB SUP TABLE TBODY TD TH THEAD TR UL'
  ).split(' '),
)
function live(html: string): string[] {
  const holder = document.createElement('div')
  holder.innerHTML = html
  const out: string[] = []
  for (const element of holder.querySelectorAll('*')) {
    if (element.closest('.callout svg, [class*="embed"] svg')) continue
    const cover = element.closest('.orden-cover') !== null
    if (!OURS.has(element.tagName)) out.push(element.tagName)
    if (element.tagName === 'INPUT' && element.getAttribute('type') !== 'checkbox') out.push('INPUT')
    if (element.tagName === 'BUTTON' && !element.closest('[class*="embed"]')) out.push('BUTTON')
    for (const { name, value } of element.attributes) {
      if (/^on/i.test(name) || (name === 'style' && !cover) || name === 'srcdoc') out.push(`@${name}`)
      if (/^\s*(?:java|vb)script:/i.test(value)) out.push(`@${name}=${value}`)
    }
  }
  return out
}
describe('the words of someone else', () => {
  test('stay words after an inline tag marked reads as raw', () => {
    for (const tag of ['kbd', 'pre', 'code', 'script']) {
      const html = renderMarkdown(`x <${tag}> <img src=x onerror=alert(1) "">\n`, {
        escapeHtml: true,
      })
      expect(html, tag).toContain('&lt;img')
      expect(live(html), tag).toEqual([])
    }
  })
  test('are read by a browser as words, whatever came before them and wherever', () => {
    const wrong: string[] = []
    for (const opener of OPENERS) {
      for (const payload of PAYLOADS) {
        for (const place of PLACES) {
          const source = place(`${opener} ${payload}`)
          for (const options of OPTIONS) {
            const drew = live(renderMarkdown(source, options))
            if (drew.length) wrong.push(`${JSON.stringify(source)}: ${drew.join(' ')}`)
          }
        }
      }
    }
    expect(wrong.slice(0, 12)).toEqual([])
    expect(wrong).toHaveLength(0)
  }, 120_000)
  test('keep their entities, and their own markdown', () => {
    const html = renderMarkdown('<kbd>a &amp; *b* <c</kbd>\n', { escapeHtml: true })
    expect(html).toContain('a &amp; <em>b</em> &lt;c')
  })
})
const SPELLED = [
  ...PAYLOADS,
  '<img src=x onerror=alert(1)>',
  '<IMG/OnError=alert(1)/src=x>',
  '<img src="x"onerror="alert(1)">',
  "<img alt='\"' title=\"' onerror=alert(1) x='\" src=x>",
  '<p title="<img src=x onerror=alert(1)>">x</p>',
  '<p title=a<img src=x onerror=alert(1)>',
  '<details open ontoggle=alert(1)><summary>x</summary></details>',
  '<svg onload=alert(1)><path d="M0 0"/></svg>',
  '<svg><style><img src=x onerror=alert(1)></style></svg>',
  '<svg><style>&lt;img src=x onerror=alert(1)&gt;</style></svg>',
  '<style>a{}</style <img src=x onerror=alert(1)>',
  '<svg><a><animate attributeName="href" to="javascript:alert(1)"/>x</a></svg>',
  '<svg><use href="data:image/svg+xml,x"/><foreignObject><img src=x onerror=alert(1)></foreignObject></svg>',
  '<svg><a xlink:href="javascript:alert(1)">x</a></svg>',
  '<a href="javascript:alert(1)">x</a>',
  '<a href="#" href="javascript:alert(1)">x</a>',
  '<a href="&#106;avascript:alert(1)">x</a>',
  '<a href="&#x6A;avascript:alert(1)">x</a>',
  '<a href="&#106avascript:alert(1)">x</a>',
  '<a href="&#0000106avascript:alert(1)">x</a>',
  '<a href="javascript&colon;alert(1)">x</a>',
  '<a href="java&Tab;script:alert(1)">x</a>',
  '<a href="java\tscript:alert(1)">x</a>',
  '<a href=" &#1; javascript:alert(1)">x</a>',
  '<a href="vbscript:msgbox(1)">x</a>',
  '<a href="data:text/html,x" ping=x>x</a>',
  '<button formaction="javascript:alert(1)">x</button>',
  '<div data-srcdoc="x" class="embed-web" srcdoc=x style="width:1px">x</div>',
]
const SHOWN = new Set([...OURS, 'DETAILS', 'KBD', 'PATH', 'STYLE', 'SUMMARY', 'SVG'])
function acting(html: string): string[] {
  const first = document.createElement('div')
  first.innerHTML = html
  const holder = document.createElement('div')
  holder.innerHTML = first.innerHTML
  const out: string[] = []
  for (const element of holder.querySelectorAll('*')) {
    if (element.closest('.callout svg, a[class*="embed"], [class*="embed"] svg')) continue
    if (!SHOWN.has(element.tagName.toUpperCase())) out.push(element.tagName)
    for (const { name, value } of element.attributes) {
      if (/^(?:on|srcdoc|data-srcdoc|xlink|formaction|ping)/i.test(name)) out.push(`@${name}`)
      if (!/^(?:href|src|poster|srcset)$/.test(name)) continue
      if (!/^(?:https?|mailto|tel):$/.test(new URL(value, 'https://x.dev').protocol)) out.push(`@${name}=${value}`)
    }
  }
  return out
}
describe('in a note of the reader’s own', () => {
  test('a drawn note holds nothing that acts', () => {
    const wrong: string[] = []
    for (const opener of OPENERS) {
      for (const payload of SPELLED) {
        for (const place of PLACES) {
          const source = place(`${opener} ${payload}`)
          const found = acting(renderMarkdown(source, { toc: true, footnotes: true, cover: true, blockAnchors: true }))
          if (found.length) wrong.push(`${JSON.stringify(source)}: ${found.join(' ')}`)
        }
      }
    }
    expect(wrong.slice(0, 12)).toEqual([])
    expect(wrong).toHaveLength(0)
  }, 120_000)
  test('and what only shows stays as it was written', () => {
    for (const source of [
      '<details open="" class="more"><summary>More</summary><p align="center">a &amp; b</p></details>',
      '<p>H<sub>2</sub>O <kbd>k</kbd> <span style="color:red" title="a &quot;b&quot;">red</span></p>',
      '<table width="100%"><tbody><tr><td colspan="2" valign="top">1</td></tr></tbody></table>',
      '<picture><source media="(min-width: 1px)" srcset="a.png 1x, b.png 2x"><img src="a b.png?x=1&amp;y=2" alt="a"></picture>',
      '<video src="clip.mp4" poster="a.png" controls="" width="200"></video>',
      '<svg viewBox="0 0 2 2" fill="none"><g mask="url(#a)"><path stroke-width="2" d="M0 0"></path></g></svg>',
      '<svg><text dominant-baseline="middle" letter-spacing="2">x</text></svg>',
      '<style>.more > p { color: red } @media (width < 500px) { p { color: blue } }</style>',
      '<a name="here"></a><a href="notes/other.md#part" target="_blank">x</a>',
    ]) {
      const holder = document.createElement('div')
      holder.innerHTML = renderMarkdown(`<div>${source}</div>\n`)
      expect(holder.innerHTML.trim(), source).toBe(`<div>${source}</div>`)
    }
  })
  test('and a name in angle brackets that is no element shows as written', () => {
    expect(renderMarkdown('Promise<Response> a <config file> b\n')).toBe(
      '<p>Promise&lt;Response&gt; a &lt;config file&gt; b</p>\n',
    )
  })
  test('and of an element of HTML the page does not take, its words stay and its tags go', () => {
    expect(renderMarkdown('a <button onclick="go()">**b**</button> c\n')).toBe('<p>a <strong>b</strong> c</p>\n')
    expect(renderMarkdown('a <math><mi>x</mi><mo>=</mo><mn>1</mn></math> c\n')).toBe('<p>a x=1 c</p>\n')
    expect(renderMarkdown('<html><body>\n<p>x</p>\n</body></html>\n')).toBe('\n<p>x</p>\n')
  })
})
