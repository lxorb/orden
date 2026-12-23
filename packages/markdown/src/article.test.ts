// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import { absolutise, clean, extract, linkTitle, pageTags, pageTitle, readSnapshot, widestOf } from './article'
import { SELECTED } from './snapshot'

const PAGE = 'https://site.example/section/page.html'
const pageOf = (body: string, head = '') =>
  new DOMParser().parseFromString(`<html><head>${head}</head><body>${body}</body></html>`, 'text/html')

test.each([
  ['a.jpg 480w, b.jpg 1600w, c.jpg 800w', 'b.jpg'],
  ['a.jpg, b.jpg 2x', 'b.jpg'],
  [
    'https://c.example/w_400,h_300/a.jpg 400w, https://c.example/w_800,h_600/a.jpg 800w',
    'https://c.example/w_800,h_600/a.jpg',
  ],
  ['a.jpg', 'a.jpg'],
  ['  ,  ', null],
])('the widest a srcset of %j offers is %j', (srcset, widest) => {
  expect(widestOf(srcset)).toBe(widest)
})

test.each([
  ['<a href="other.html">x</a>', '<a href="https://site.example/section/other.html">x</a>'],
  ['<a href="/top">x</a>', '<a href="https://site.example/top">x</a>'],
  ['<a href="#part">x</a>', `<a href="${PAGE}#part">x</a>`],
  ['<a href="https://elsewhere.example/x">x</a>', '<a href="https://elsewhere.example/x">x</a>'],
  ['<a href="javascript:alert(1)">x</a>', '<a>x</a>'],
  ['<a href="java&#9;script:alert(1)">x</a>', '<a>x</a>'],
  ['<a href="java&#10;script:alert(1)">x</a>', '<a>x</a>'],
  ['<a href="  JavaScript:alert(1)">x</a>', '<a>x</a>'],
  ['<a href="data:text/html,<b>hi</b>">x</a>', '<a>x</a>'],
  ['<img src="photo.jpg">', '<img src="https://site.example/section/photo.jpg">'],
  ['<img src="" data-src="/late.jpg">', '<img src="https://site.example/late.jpg">'],
  ['<img src="data:image/gif;base64,R0lGOD" data-original="/real.png">', '<img src="https://site.example/real.png">'],
  ['<img src="/a.jpg" srcset="/a.jpg 1x" data-src="/a.jpg">', '<img src="https://site.example/a.jpg">'],
  [
    '<picture><source srcset="s.jpg 400w, l.jpg 1200w"><img src="" alt="a"></picture>',
    '<img src="https://site.example/section/l.jpg" alt="a">',
  ],
  ['<p>before<img>after</p>', '<p>beforeafter</p>'],
])('%j has whole addresses, and none that runs: %j', (body, wanted) => {
  const page = pageOf(body)
  absolutise(page.body, PAGE)
  expect(page.body.innerHTML).toBe(wanted)
})

test.each([
  ['<p>keep</p><script>x</script><style>y</style><iframe></iframe>', '<p>keep</p>'],
  ['<p>keep</p><div aria-hidden="true">icon</div>', '<p>keep</p>'],
  ['<div aria-hidden="true"><p>words</p><math alttext="x"><mi>x</mi></math></div>', ''],
  [
    '<p>so <span class="mathml" style="display: none;"><math alttext="x"><mi>x</mi></math></span><img src="f.svg" aria-hidden="true" alt="x"> is</p>',
    '<p>so <span class="mathml"><math alttext="x"><mi>x</mi></math></span> is</p>',
  ],
  [
    '<div onmouseover="run()" style="position:fixed" class="prose"><img src="a.png" onerror="run()" alt="a"><a href="/b" onfocus="run()">b</a></div>',
    '<div class="prose"><img src="a.png" alt="a"><a href="/b">b</a></div>',
  ],
  ['<li><input type="checkbox"><input type="text"></li>', '<li><input type="checkbox"></li>'],
])('%j is cleaned to %j', (body, wanted) => {
  const page = pageOf(body)
  clean(page.body)
  expect(page.body.innerHTML).toBe(wanted)
})
test('the element a selection began in is cleaned as well', () => {
  const one = pageOf('<p onmouseover="run()">keep</p>').querySelector('p')!
  clean(one)
  expect(one.outerHTML).toBe('<p>keep</p>')
})

describe('what a page says about itself', () => {
  const forty = Array.from({ length: 40 }, (_, at) => `tag${at}`)
  test.each([
    ['<meta name="keywords" content="one, two , one,three">', ['one', 'two', 'three']],
    ['<meta property="article:tag" content="A"><meta property="article:tag" content="B">', ['A', 'B']],
    [`<meta name="keywords" content="${forty.join(',')}">`, forty.slice(0, 8)],
    ['', []],
  ])('the tags of %j are %j, eight at most', (head, tags) => {
    expect(pageTags(pageOf('', head))).toEqual(tags)
  })
  test.each([
    ['<title>A page</title>', PAGE, 'A page'],
    ['<title>Deep work | Journal</title><meta property="og:title" content="Deep work">', PAGE, 'Deep work'],
    ['', 'https://site.example/notes/deep-work.html', 'deep-work'],
    ['', 'https://site.example/', 'site.example'],
  ])('%j at %s is called %s', (head, address, title) => {
    expect(pageTitle(pageOf('', head), address)).toBe(title)
  })
  test.each([
    ['The\n  long   read', 'The long read'],
    ['<img src="a.png">', 'deep-work'],
  ])('a link showing %j is called %s', (inner, title) => {
    const address = 'https://elsewhere.example/deep-work'
    expect(linkTitle(pageOf(`<a href="${address}">${inner}</a>`), address)).toBe(title)
  })
})

describe('what is clipped', () => {
  const TITLE = '<title>A page</title>'
  const words = `<p>${'An ordinary sentence of an ordinary article. '.repeat(20)}</p>`
  const clipped = (body: string, head = '') => extract(pageOf(body, head), 'page', PAGE).html
  test('of a link is the address, and of a selection of nothing is nothing', () => {
    const page = pageOf('<p>a paragraph</p>', TITLE)
    expect(extract(page, 'link', PAGE)).toEqual({ kind: 'link', url: PAGE, title: 'A page', html: '', tags: [] })
    expect(extract(page, 'selection', PAGE).html).toBe('')
  })
  test('of a page too short for an article is its body', () => {
    const page = pageOf('<p>Three words only.</p>', TITLE)
    expect(extract(page, 'page', PAGE)).toMatchObject({ title: 'A page', html: expect.stringContaining('Three words') })
  })
  test('of an article keeps its photographs, from the base the page names', () => {
    const picture = '<p><picture><source srcset="s.jpg 400w, l.jpg 1200w"><img alt="a"></picture></p>'
    const html = clipped(`<article>${words}${picture}${words}</article>`, '<base href="https://cdn.example/assets/">')
    expect(html).toContain('https://cdn.example/assets/l.jpg')
    expect(html).not.toContain('<picture')
  })
  test('of a form is what it says, not what it asks', () => {
    expect(clipped('<form><table><tr><td>Result A</td></tr></table></form>')).toContain('Result A')
    expect(clipped('<form><p>Search results</p><ul><li>r1</li></ul></form>')).toMatch(/Search results[^]*r1/)
    const html = clipped(`<article>${words}<form><label>Mail</label><input><button>Go</button></form></article>`)
    expect(html).toContain('ordinary')
    expect(html).not.toMatch(/Mail|Go</)
  })
})

describe('a page a web tab wrote down', () => {
  const read = (head: string, body: string, mark = '') =>
    readSnapshot(`<!DOCTYPE html><html ${mark}><head>${head}</head><body>${body}</body></html>`, PAGE)
  const ARTICLE = `<article><h1>Heading</h1>${'<p>Words worth keeping, said at length. </p>'.repeat(12)}</article>`
  test('is read for its article, and runs nothing the page wrote', () => {
    const page = read(
      '<title>Tab</title><meta name="keywords" content="one, two"><script>window.ran = true</script>',
      `<nav>Menu</nav><img src="x" onerror="window.ran = true">${ARTICLE}`,
    )
    expect(page).toMatchObject({
      kind: 'page',
      tags: ['one', 'two'],
      html: expect.stringContaining('Words worth keeping'),
    })
    expect(page.html).not.toContain('Menu')
    expect(window).not.toHaveProperty('ran')
  })
  test.each([
    ['', 'https://site.example/section/x.html'],
    ['<base href="https://cdn.example/docs/">', 'https://cdn.example/docs/x.html'],
  ])('is the selection where the page marked one, its links whole from %j', (base, address) => {
    const head = `${base}<title>Tab</title><meta property="article:tag" content="Kept">`
    expect(read(head, '<p>Only <a href="x.html">this</a>.</p>', SELECTED)).toMatchObject({
      kind: 'selection',
      title: 'Tab',
      tags: ['Kept'],
      html: `<p>Only <a href="${address}">this</a>.</p>`,
    })
  })
})
