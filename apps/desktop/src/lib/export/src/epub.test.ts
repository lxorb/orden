// @vitest-environment jsdom
import { renderMarkdown } from '@orden/markdown'
import '@orden/markdown/eager'
import JSZip from 'jszip'
import { describe, expect, test } from 'vitest'
import { type EpubOptions, forReading, toEpub } from './epub'
import type { Picture } from './pictures'

const NOTE = `# Handbook

[toc]

Prose with **strong**, *slight*, a [link](https://orden.dev), $E=mc^2$ and a note[^1].

Guard: a < b && c > d

## Table

| Left | Right |
| - | - |
| 1 | 2 |

## Code

\`\`\`ts
const answer = 42
\`\`\`

$$
\\int_0^1 x\\,dx
$$

- [x] done
- [ ] open

> Careful.

![One](assets/one.png)

![Two](assets/two%20picture.jpg)

<!-- a plain note -->

<!-- careful -- here -->

# Appendix

Nothing much.

[^1]: The note.
`
const PICTURES: Picture[] = [
  {
    src: 'assets/one.png',
    name: 'one.png',
    mime: 'image/png',
    bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]),
  },
  {
    src: 'assets/two%20picture.jpg',
    name: 'two picture.jpg',
    mime: 'image/jpeg',
    bytes: new Uint8Array([255, 216, 255, 224, 9, 9, 9]),
  },
]
const MODIFIED = '2026-09-04T12:34:56.789Z'
const BASE: EpubOptions = {
  title: 'Orden Handbook',
  author: 'Ada Lovelace',
  lang: 'de',
  identifier: 'urn:uuid:7f1c9f5e-0000-4000-8000-0123456789ab',
  modified: MODIFIED,
  body: renderMarkdown(NOTE, { footnotes: true, toc: true }),
  css: '#write { max-width: 40em; }\n.katex { font-family: "KaTeX_Main", serif; }\n',
  pictures: PICTURES,
}
interface Book {
  bytes: Uint8Array
  names: string[]
  container: string
  opf: string
  nav: string
  ncx: string
  sections: string[]
  bytesOf: (path: string) => Promise<Uint8Array>
}
async function openBook(bytes: Uint8Array): Promise<Book> {
  const zip = await JSZip.loadAsync(bytes)
  const text = async (path: string): Promise<string> => {
    const file = zip.file(path)
    if (!file) throw new Error(`${path} is not in the book`)
    return file.async('string')
  }
  const names = Object.keys(zip.files)
  const parts = names.filter((name) => /^OEBPS\/text\/section-\d+\.xhtml$/.test(name)).sort()
  return {
    bytes,
    names,
    container: await text('META-INF/container.xml'),
    opf: await text('OEBPS/package.opf'),
    nav: await text('OEBPS/nav.xhtml'),
    ncx: await text('OEBPS/toc.ncx'),
    sections: await Promise.all(parts.map(text)),
    bytesOf: async (path: string) => {
      const file = zip.file(path)
      if (!file) throw new Error(`${path} is not in the book`)
      return file.async('uint8array')
    },
  }
}
function firstEntry(bytes: Uint8Array): { name: string; method: number; content: string } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const nameLength = view.getUint16(26, true)
  const extraLength = view.getUint16(28, true)
  const start = 30 + nameLength + extraLength
  return {
    name: new TextDecoder().decode(bytes.subarray(30, 30 + nameLength)),
    method: view.getUint16(8, true),
    content: new TextDecoder().decode(bytes.subarray(start, start + view.getUint32(22, true))),
  }
}
const book = await openBook(await toEpub(BASE))
const bookOf = async (changed: Partial<EpubOptions>): Promise<Book> =>
  openBook(await toEpub({ ...BASE, pictures: [], ...changed }))
const malformed = (xml: string): string | null =>
  new DOMParser().parseFromString(xml, 'application/xml').querySelector('parsererror')?.textContent ?? null
const writtenOf = async (body: string): Promise<string> => {
  const [page = ''] = (await bookOf({ body })).sections
  expect(malformed(page), body).toBe(null)
  return page
}
const bookText = async (one: Book, path: string): Promise<string> => new TextDecoder().decode(await one.bytesOf(path))
describe('the package', () => {
  test('opens with an uncompressed mimetype', () => {
    const first = firstEntry(book.bytes)
    expect(book.names[0]).toBe('mimetype')
    expect(first.name).toBe('mimetype')
    expect(first.method).toBe(0)
    expect(first.content).toBe('application/epub+zip')
  })
  test('points a reader at the package document', () => {
    expect(book.container).toContain('full-path="OEBPS/package.opf"')
    expect(book.container).toContain('media-type="application/oebps-package+xml"')
  })
  test('says what the book is', () => {
    expect(book.opf).toContain('<package version="3.0" unique-identifier="pub-id"')
    expect(book.opf).toContain(`<dc:identifier id="pub-id">${BASE.identifier}</dc:identifier>`)
    expect(book.opf).toContain('<dc:title>Orden Handbook</dc:title>')
    expect(book.opf).toContain('<dc:language>de</dc:language>')
    expect(book.opf).toContain('<dc:creator>Ada Lovelace</dc:creator>')
  })
  test('dates itself to the instant it was given, to the second', () => {
    expect(book.opf).toContain('<meta property="dcterms:modified">2026-09-04T12:34:56Z</meta>')
  })
  test('leaves the author out when there is none', async () => {
    const bare = await openBook(await toEpub({ ...BASE, author: null }))
    expect(bare.opf).not.toContain('dc:creator')
  })
  test('gives every manifest item its own id, and the nav its property', () => {
    const ids = [...book.opf.matchAll(/<item id="([^"]+)"/g)].map(([, id]) => id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)
    expect(book.opf).toMatch(/<item id="nav" href="nav\.xhtml"[^>]*properties="nav"/)
    expect(book.opf).toContain('media-type="application/x-dtbncx+xml"')
  })
  test('reads in an order that resolves', () => {
    const ids = new Set([...book.opf.matchAll(/<item id="([^"]+)"/g)].map(([, id]) => id))
    const spine = [...book.opf.matchAll(/<itemref idref="([^"]+)"/g)].map(([, id]) => id)
    expect(spine).toEqual(['sec-1', 'sec-2'])
    for (const id of spine) expect(ids.has(id)).toBe(true)
  })
  test('has every file its manifest names', () => {
    const hrefs = [...book.opf.matchAll(/<item [^>]*href="([^"]+)"/g)].map(([, href]) => href ?? '')
    expect(hrefs.length).toBeGreaterThan(4)
    for (const href of hrefs) {
      expect(book.names).toContain(`OEBPS/${decodeURIComponent(href)}`)
    }
  })
  test('carries the stylesheet it was given', async () => {
    const css = new TextDecoder().decode(await book.bytesOf('OEBPS/styles/document.css'))
    expect(css).toBe(BASE.css)
  })
})
describe('the two tables of contents', () => {
  test('list one entry per part, with its headings under it', () => {
    expect(book.nav).toContain('epub:type="toc"')
    expect(book.nav).toContain('<a href="text/section-1.xhtml">Handbook</a>')
    expect(book.nav).toContain('<a href="text/section-2.xhtml">Appendix</a>')
    expect(book.nav).toContain('<a href="text/section-1.xhtml#table">Table</a>')
    expect(book.nav).toContain('<a href="text/section-1.xhtml#code">Code</a>')
  })
  test('say the same thing again for a reader older than EPUB 3', () => {
    expect(book.names).toContain('OEBPS/toc.ncx')
    expect(book.opf).toContain('<spine toc="ncx">')
    expect(book.ncx).toContain('<text>Handbook</text>')
    expect(book.ncx).toContain('<text>Appendix</text>')
    expect(book.ncx).toContain('<content src="text/section-1.xhtml#table" />')
    const order = [...book.ncx.matchAll(/playOrder="(\d+)"/g)].map(([, at]) => Number(at))
    expect(order).toEqual([1, 2, 3, 4])
  })
  test('name the contents in the namespace an older reader looks in', () => {
    expect(book.ncx).toContain('xmlns="http://www.daisy.org/z3986/2005/ncx/"')
    expect(book.ncx).toContain('"http://www.daisy.org/z3986/2005/ncx-2005-1.dtd"')
    expect(book.ncx).not.toContain('/ns/z3986')
  })
})
describe('what a reader that checks the book insists on', () => {
  test('a column’s alignment is a style, since XHTML5 dropped the attribute, and a style of its own stays', async () => {
    const page = await writtenOf(
      '<table><tr><th align="center">A</th><td align="left" style="color: red">1</td></tr></table>',
    )
    expect(page).toContain('<th style="text-align: center">')
    expect(page).toContain('<td style="text-align: left; color: red">')
  })
  test('a paragraph inside a diagram’s label becomes a span, which may hold one', async () => {
    const page = await writtenOf(
      '<svg><foreignObject><div><span class="nodeLabel"><p>A</p></span></div></foreignObject></svg><p>B</p>',
    )
    expect(page).toContain('<span class="nodeLabel"><span>A</span></span>')
    expect(page).toContain('<p>B</p>')
  })
  test('raw HTML no XML could hold still makes a page that opens', async () => {
    expect(
      await writtenOf(
        '<o:p>Word</o:p> <p @click="go" v-on:x="1" a:b="2" xmlns="x">AT&T &uuml; &madeup; a < b<br><!-- one -- two --><template><b>x</template>',
      ),
    ).toContain('Word <p>AT&amp;T ü &amp;madeup; a &lt; b<br /></p>')
    expect(await writtenOf('<svg><use xlink:href="#a"></use></svg><math><mi>x</mi></math>')).toContain('<mi>x</mi>')
  })
  test('a part that draws an SVG says so in the manifest', async () => {
    const drawn = await bookOf({
      body: '<h1>Drawn</h1>\n<figure class="diagram"><svg viewBox="0 0 2 2"></svg></figure>',
    })
    expect(drawn.opf).toMatch(/<item id="sec-1"[^>]*properties="svg"/)
  })
  test('a part with no SVG in it declares nothing', async () => {
    const plain = await bookOf({ body: '<h1>Plain</h1>\n<p>words</p>' })
    expect(plain.opf).not.toMatch(/<item id="sec-1"[^>]*properties=/)
  })
  test('the paper rules stay out of a book, which has no paper', () => {
    const css = 'a { color: red }\n@media print {\n  b { color: blue }\n}\ni { color: green }\n'
    expect(forReading(css)).toBe('a { color: red }\n\ni { color: green }\n')
  })
  test('a nested block inside the paper rules goes with them', () => {
    const css = '@media print { @page { margin: 1cm } p { color: red } }\na { color: red }\n'
    expect(forReading(css)).toBe('\na { color: red }\n')
  })
  test('a stylesheet with no paper rules comes back untouched', () => {
    const css = 'a { color: red }\n@media screen { b { color: blue } }\n'
    expect(forReading(css)).toBe(css)
  })
  test('the book’s own stylesheet keeps the prose rules and drops the sheet', async () => {
    const paged = await bookOf({
      css: '#write p { color: red }\n@media print {\n  @page { size: A4 }\n  #write a::after { content: attr(href) }\n}\n',
    })
    const sheet = await bookText(paged, `OEBPS/styles/document.css`)
    expect(sheet).toContain('#write p { color: red }')
    expect(sheet).not.toContain('@page')
    expect(sheet).not.toContain('@media print')
  })
})
describe('the parts', () => {
  test('start at every heading of the split level', () => {
    expect(book.sections).toHaveLength(2)
    expect(book.sections[0]).toContain('<h1 id="handbook">Handbook</h1>')
    expect(book.sections[0]).toContain('<h2 id="table">Table</h2>')
    expect(book.sections[1]).toContain('<h1 id="appendix">Appendix</h1>')
    expect(book.sections[1]).not.toContain('id="handbook"')
  })
  test('each stand alone as an XHTML document', () => {
    for (const section of book.sections) {
      expect(section.startsWith('<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>')).toBe(true)
      expect(section).toContain('<html xmlns="http://www.w3.org/1999/xhtml"')
      expect(section).toContain('xmlns:epub="http://www.idpf.org/2007/ops"')
      expect(section).toContain('xml:lang="de"')
      expect(section).toContain('lang="de"')
      expect(section).toContain('<link rel="stylesheet" type="text/css" href="../styles/document.css" />')
      expect(section).toContain('<title>')
    }
  })
  test('keep the footnotes in the last one', () => {
    expect(book.sections[0]).not.toContain('class="footnotes"')
    expect(book.sections[1]).toContain('<section class="footnotes">')
    expect(book.sections[1]).toContain('The note.')
  })
  test('point a link at the file the id it names is in', async () => {
    expect(book.sections[0]).toContain('href="section-2.xhtml#fn-1"')
    expect(book.sections[0]).toContain('href="#handbook"')
    expect(book.sections[1]).toContain('href="section-1.xhtml#fnref-1"')
    const body = '<h1>A</h1><p><a href="#%C3%BCber">x</a></p><h1 id="über">B</h1>'
    const { sections } = await openBook(await toEpub({ ...BASE, body }))
    expect(sections[0]).toContain('href="section-2.xhtml#%C3%BCber"')
  })
  test('carry the maths as KaTeX drew it', () => {
    expect(book.sections[0]).toContain('<span class="math-inline"')
    expect(book.sections[0]).toContain('class="katex"')
    expect(book.sections[0]).toContain('<div class="math-block"')
    expect(book.sections[0]).not.toContain('<math')
  })
  test('leave the characters XML is fussiest about as the renderer escaped them', () => {
    expect(book.sections[0]).toContain('Guard: a &lt; b &amp;&amp; c &gt; d')
  })
  test('close the void elements a task list and a picture bring with them', () => {
    expect(book.sections[0]).toContain('<input checked="" disabled="" type="checkbox" />')
    expect(book.sections[0]).not.toMatch(/<(?:input|img|br|hr)\b[^>]*[^/]>/)
  })
})
describe('the pictures', () => {
  test('travel as their own bytes, under a name a URL can carry', async () => {
    expect(await book.bytesOf('OEBPS/images/one.png')).toEqual(PICTURES[0]?.bytes)
    expect(await book.bytesOf('OEBPS/images/two picture.jpg')).toEqual(PICTURES[1]?.bytes)
    expect(book.opf).toContain('href="images/two%20picture.jpg" media-type="image/jpeg"')
  })
  test('are pointed at from the body rather than where the note wrote them', () => {
    expect(book.sections[0]).toContain('src="../images/one.png"')
    expect(book.sections[0]).toContain('src="../images/two%20picture.jpg"')
    expect(book.sections[0]).not.toContain('assets/one.png')
  })
  test('keep the src the note wrote when the caller could not read them', async () => {
    const missing = await openBook(await toEpub({ ...BASE, pictures: [] }))
    expect(missing.sections[0]).toContain('src="assets/one.png"')
  })
  test('stay inside the book however they are named', async () => {
    const escaping = await openBook(
      await toEpub({
        ...BASE,
        pictures: [{ ...PICTURES[0], name: '../../escaped.png' } as Picture],
      }),
    )
    for (const name of escaping.names) expect(name).not.toContain('..')
  })
  test('cannot break the manifest open with the type they claim', async () => {
    const hostile = await openBook(
      await toEpub({
        ...BASE,
        pictures: [{ ...PICTURES[0], mime: 'image/png" properties="nav' } as Picture],
      }),
    )
    expect(malformed(hostile.opf)).toBe(null)
    expect(hostile.opf).not.toContain('media-type="image/png" properties="nav"')
  })
})
describe('every part of the book', () => {
  test('is XML a reader will parse', () => {
    const parts: Record<string, string> = {
      'META-INF/container.xml': book.container,
      'OEBPS/package.opf': book.opf,
      'OEBPS/nav.xhtml': book.nav,
      'OEBPS/toc.ncx': book.ncx,
      ...Object.fromEntries(book.sections.map((body, at) => [`section-${at + 1}.xhtml`, body])),
    }
    for (const [name, body] of Object.entries(parts)) {
      expect(malformed(body), name).toBe(null)
    }
  })
  test('puts none of the writer’s own comments in the book', () => {
    expect(book.sections[0]).not.toContain('a plain note')
    expect(book.sections[0]).not.toContain('-- here')
  })
})
test('a heading inside a quote starts no part', async () => {
  const quoted = await bookOf({ body: '<h1>a</h1>\n<blockquote>\n<h1>b</h1>\n</blockquote>\n<h1>c</h1>\n' })
  expect(quoted.sections).toHaveLength(2)
  expect(quoted.sections[0]).toContain('<blockquote>')
})
describe('characters XML cannot carry', () => {
  const FORBIDDEN = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/u
  test('leave no part of the book', async () => {
    const one = await bookOf({
      title: 'T\u0001itle',
      author: 'A\ufffeuthor',
      body: renderMarkdown('# He\u000bad\n\nword\u0001 <!-- no\u0001te --> <span da\u0001ta="v\u0001">x</span>\n'),
    })
    const parts = one.names.filter((name) => /\.(xhtml|opf|ncx|xml)$/.test(name))
    expect(parts.length).toBeGreaterThan(3)
    for (const path of parts) {
      expect(FORBIDDEN.test(await bookText(one, path)), path).toBe(false)
    }
  })
  test('nor a reference to one, while the rest stay', async () => {
    expect(await writtenOf('<p>a&#1;b&#xFFFE;c&#65;&#x1F600;one\u000btwo</p>')).toContain('<p>abcA\u{1F600}one two</p>')
  })
})
