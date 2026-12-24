import { describe, expect, test } from 'vitest'
import { renderMarkdown, type RenderOptions } from './index'

const NOTES: Record<string, string> = {
  plan: '/notes/plan',
  spark: '/notes/spark',
  'paper.pdf': '/i/abc.pdf',
  intro: 'C#/Intro.md',
  're: lunch': 'Re: lunch.md',
}
const BODIES: Record<string, string> = {
  plan: '# The plan\n\nFirst part.\n\n## Later\n\nSecond part.\n',
  spark: 'A single idea. ^abc123\n\nAnother paragraph.\n',
  outer: 'Outer says: ![[plan]] and [[Spark]]\n',
  self: 'Round and round ![[self]]\n',
}
const resolveLink: RenderOptions['resolveLink'] = ({ target }) => {
  const href = NOTES[target.toLowerCase()]
  return href === undefined ? null : { href }
}
const resolveEmbed = ({ target }: { target: string }) => BODIES[target.toLowerCase()] ?? null
const space = { resolveLink, resolveEmbed }
type Row = [source: string, has: string[], lacks?: string[], options?: RenderOptions]
const draws = (rows: Row[]) =>
  test.each(rows)('%j has %j and not %j', (source, has, lacks = [], options = space) => {
    const html = renderMarkdown(source, options)
    for (const part of has) expect(html).toContain(part)
    for (const part of [...lacks, '<p><figure']) expect(html).not.toContain(part)
  })
const count = (html: string, part: string) => html.split(part).length - 1

describe('a wikilink on a page', () => {
  draws([
    ['see [[Plan]] now', ['see <a class="wikilink" href="/notes/plan">Plan</a> now']],
    ['[[Plan|the plan]]', ['<a class="wikilink" href="/notes/plan">the plan</a>']],
    ['[[Plan#Some Heading]]', ['href="/notes/plan#some-heading"']],
    ['[[Intro#Start]]', ['href="C%23/Intro.md#start"']],
    ['[[Re: lunch]]', ['<a class="wikilink" href="Re%3a%20lunch.md">Re: lunch</a>']],
    ['[[paper.pdf#page=3]]', ['<a class="wikilink" href="/i/abc.pdf#page=3">paper.pdf#page=3</a>']],
    ['see [[Nowhere]] now', ['see Nowhere now'], ['<a']],
    ['see [[Plan|the plan]] now', ['see the plan now'], ['<a'], {}],
    ['`[[Plan]]`', ['<code>[[Plan]]</code>']],
    ['```\n[[Plan]]\n```', ['[[Plan]]'], ['<a']],
    ['\\[[Plan]]', ['[[Plan]]'], ['<a']],
  ])
})

describe('what a wikilink cannot do to the page', () => {
  const to = (href: string, text?: string): RenderOptions => ({
    resolveLink: () => (text === undefined ? { href } : { href, text }),
  })
  const IMG = '<img src=x onerror=alert(1)>'
  draws([
    ['[[x]]', ['x'], ['javascript', '<a'], to('javascript:alert(1)')],
    ['[[x]]', ['href="/a%22onmouseover=%22alert(1)"'], ['onmouseover="'], to('/a"onmouseover="alert(1)')],
    ['[[x]]', ['href="javascript&amp;colon;alert(1)"'], ['javascript&colon;'], to('javascript&colon;alert(1)')],
    [`[[Plan|${IMG}]]`, ['&lt;img'], ['<img']],
    ['[[Plan]]', ['&lt;script'], ['<script'], to('/a', '<script>alert(1)</script>')],
    ['![[bad]]', ['&lt;img'], ['<img'], { escapeHtml: true, resolveEmbed: () => IMG }],
    ['![[plan|<b>x</b>]]', ['<figcaption>&lt;b&gt;x&lt;/b&gt;</figcaption>']],
    ['<!--orden:embed:0-->\n\n![[plan]]', ['The plan'], ['orden:embed:0']],
    ['![[a" onerror="alert(1).pdf]]', ['<figure'], ['onerror="alert(1)']],
    ['![[a" onerror="alert(1).mp4]]', ['<video'], ['onerror="alert(1)']],
    ['![[javascript:alert(1)//x.mp3]]', [], ['<audio', 'src=']],
  ])
})

describe('an embed on a page', () => {
  draws([
    ['![[plan]]', ['<figure class="embed">', '<h1>The plan</h1>', 'First part.', '<figcaption>plan</figcaption>']],
    ['![[plan#Later]]', ['Second part.'], ['First part.']],
    [
      '![[spark#^abc123]]',
      ['<p>A single idea.</p>', '<figcaption>spark#^abc123</figcaption>'],
      ['idea. ^abc123', 'Another paragraph.'],
    ],
    ['see ![[plan]] now', ['see', 'href="/notes/plan"'], ['<figure']],
    ['![[plan#Nowhere]]', ['plan#Nowhere'], ['<figure']],
    ['![[Nothing]]', ['Nothing'], ['<figure']],
    ['![[plan]]', ['plan'], ['<figure'], {}],
    ['![[shot.png]]', ['<img src="shot.png" alt="">'], ['<figure']],
  ])
  test('is one level deep: what it embeds is a link, and one that embeds itself stops', () => {
    const outer = renderMarkdown('![[outer]]', space)
    expect([count(outer, 'Outer says:'), count(outer, 'First part.'), count(outer, '<figure')]).toEqual([1, 0, 1])
    expect(outer).toContain('href="/notes/spark"')
    const self = renderMarkdown('![[self]]', space)
    expect([count(self, 'Round and round'), count(self, '<figure')]).toEqual([1, 1])
    expect(count(renderMarkdown('![[plan]]\n\n![[spark]]', space), '<figure')).toBe(2)
  })
})

describe('a file embedded in a note', () => {
  draws([
    ['![[clip.mp3]]', ['<audio class="embed-media" controls preload="metadata"', 'src="clip.mp3"'], ['autoplay']],
    ['![[a.weba]]', ['<audio']],
    ...['mp4', 'webm', 'mov'].map((kind): Row => [`![[demo.${kind}]]`, ['<video class="embed-media"']]),
    ['before ![[clip.mp3]] after', ['before <audio', ' after']],
    ['![[shot.png|300]]', ['width="300"']],
    ['![[shot.png|300x200]]', ['width="300" height="200"']],
    ['![[demo.mp4|480]]', ['width="480"']],
    ['![[shot.png|the sketch]]', ['alt="the sketch"']],
    ['![[clip.mp3|the take]]', ['title="the take"']],
    [
      '![[paper.pdf#page=3]]',
      [
        '<figure class="embed embed-file" data-kind="pdf"',
        'href="/i/abc.pdf#page=3"',
        'paper.pdf#page=3',
        '<svg',
        'data-file="paper.pdf"',
        'data-page="3"',
      ],
    ],
    ['![[paper.pdf]]', ['<figure'], ['data-page']],
    ['![[board.canvas]]', ['data-kind="canvas"', 'data-file="board.canvas"'], ['data-page=']],
    ['![[list.base]]', ['data-kind="base"'], ['<audio']],
    ['![[missing.pdf]]', ['missing.pdf'], ['<a']],
    ...['png', 'mp3', 'mp4', 'pdf', 'canvas'].map((kind): Row => {
      const resolveAll = { resolveEmbed: () => 'Something else' }
      return [`![[a.${kind}]]`, [`a.${kind}`], ['Something else'], resolveAll]
    }),
  ])
})

describe('what stands in an embedded note', () => {
  const plan = { text: 'see [[Budget]] and [b](Budget.md)\n', escapeHtml: false, path: '/W/Q1/Plan.md' }
  test('finds its links and pictures from that note, and those of the page from the page', () => {
    const asked: (string | boolean | undefined)[][] = []
    const html = renderMarkdown('[[Budget]] ![](pic.png)\n\n![[shot.png]]\n\n![[Plan]]\n', {
      resolveEmbed: () => ({ ...plan, text: `${plan.text}\n![](../a.png)\n` }),
      resolveLink: ({ target }, from) => ({ href: from ? `Q1/${target}.md` : `${target}.md` }),
      resolveNoteFrom: (target, from) => (from.path === plan.path ? `Q1/${target}` : null),
      resolvePicture: (src, wikilink, from) => `found/${asked.push([src, wikilink, from?.path])}.png`,
    })
    expect(asked).toEqual([
      ['pic.png', false, undefined],
      ['shot.png', true, undefined],
      ['../a.png', false, plan.path],
    ])
    expect(html).toContain('<a class="wikilink" href="Budget.md">Budget</a> <img src="found/1.png"')
    expect(html).toContain('<a class="wikilink" href="Q1/Budget.md">Budget</a>')
    expect(html).toContain('<a class="wikilink" href="Q1/Budget.md">b</a>')
  })
  test.each<[text: string, link: string, found: (target: string) => string | null]>([
    ['[b](Budget "tip")', '<a class="wikilink" href="Q1/Budget.md" title="tip">b</a>', (target) => `Q1/${target}.md`],
    ['[v](<V 2.0>)', '<a class="wikilink" href="Q1/V%202.0.md">v</a>', (target) => `Q1/${decodeURI(target)}.md`],
    ['[b](Budget.md)', '<a href="Budget.md">b</a>', () => null],
  ])('%s leads where that note can reach, or stays the link it was', (text, link, resolveNoteFrom) => {
    expect(renderMarkdown('![[Plan]]', { resolveEmbed: () => ({ ...plan, text }), resolveNoteFrom })).toContain(link)
  })
  test('has footnotes with ids of their own, and a note named like one is a note', () => {
    const html = renderMarkdown('Host says[^1].\n\n![[E]]\n\n[^1]: Host note.\n', {
      footnotes: true,
      resolveEmbed: () => 'Embed says[^1], [[fn-plan]] and [m](fnref-x.md).\n\n[^1]: Embed note.\n',
      resolveLink: ({ target }) => ({ href: `${target}.md` }),
    })
    expect([count(html, 'id="fn-1"'), count(html, 'id="fnref-1"')]).toEqual([1, 1])
    expect(html).toContain('<li id="e0-fn-1"><a class="footnote-back" href="#e0-fnref-1">')
    expect(html).not.toContain('<section class="footnotes"><ol><section class="footnotes">')
    expect(html).toContain('href="fn-plan.md"')
    expect(html).toContain('href="fnref-x.md"')
  })
})

test('a cover is looked up as the note names it', () => {
  const html = renderMarkdown('---\ncover: photo.png\n---\n\nWords\n', {
    cover: true,
    resolvePicture: (src) => `../attachments/${src}`,
  })
  expect(html).toContain('<img src="../attachments/photo.png"')
})
