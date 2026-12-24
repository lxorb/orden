import { attributeText, escapeAll, fragment } from '@orden/markdown/html'
import { claimName, type ZipEntry as Entry, zipOf } from '../../files-out/src/api'
import { type Picture, suffixFor } from './pictures'
import { legalXml, wellFormed, written } from './xhtml'

export interface EpubOptions {
  title: string
  author: string | null
  lang: string
  identifier: string
  modified: string
  body: string
  css: string
  pictures: readonly Picture[]
}
const MIMETYPE = 'application/epub+zip'
const XHTML_TYPE = 'application/xhtml+xml'
const STYLESHEET = 'styles/document.css'
const said = (text: string): string => escapeAll(legalXml(text))
const sectionFile = (index: number): string => `section-${index + 1}.xhtml`
function sectionsOf(body: HTMLElement): HTMLElement[] {
  const opened = () => body.ownerDocument.createElement('div')
  let open = opened()
  const sections = [open]
  for (const node of [...body.childNodes]) {
    if (node.nodeName === 'H1' && open.innerHTML.trim()) sections.push((open = opened()))
    open.append(node)
  }
  return sections
}
function crossLinked(sections: readonly HTMLElement[]): void {
  const places = new Map<string, number>()
  sections.forEach((section, index) => {
    for (const { id } of section.querySelectorAll('[id]'))
      for (const one of [id, fragment(id)]) if (!places.has(one)) places.set(one, index)
  })
  sections.forEach((section, index) => {
    for (const link of section.querySelectorAll('a[href^="#"]')) {
      const to = link.getAttribute('href') ?? ''
      const place = places.get(to.slice(1))
      if (place !== undefined && place !== index) link.setAttribute('href', sectionFile(place) + to)
    }
  })
}
interface Mark {
  title: string
  id: string
}
interface Part {
  file: string
  title: string
  marks: Mark[]
  svg: boolean
  xhtml: string
}
const wordsIn = (element: Element | null): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
function partOf(section: HTMLElement, index: number, bookTitle: string): Part {
  section.id = 'write'
  return {
    file: sectionFile(index),
    title: wordsIn(section.querySelector('h1')) || bookTitle,
    marks: [...section.querySelectorAll('h2[id]')].map((mark) => ({ title: wordsIn(mark), id: mark.id })),
    svg: section.querySelector('svg') !== null,
    xhtml: written(section),
  }
}
interface Image {
  src: string
  id: string
  path: string
  href: string
  type: string
  bytes: Uint8Array
}
function imagesOf(pictures: readonly Picture[]): Image[] {
  const taken = new Set<string>()
  return pictures.map((picture, index) => {
    const wanted = /\.[A-Za-z0-9]+$/.test(picture.name) ? picture.name : `${picture.name}.${suffixFor(picture.mime)}`
    const name = claimName(wanted, taken)
    return {
      src: attributeText(picture.src),
      id: `img-${index + 1}`,
      path: `images/${name}`,
      href: `images/${encodeURIComponent(name)}`,
      type: picture.mime,
      bytes: picture.bytes,
    }
  })
}
function bodyOf(html: string, images: readonly Image[]): HTMLElement {
  const { body } = wellFormed(`<body>${html}`)
  const inside = new Map(images.map((image) => [image.src, `../${image.href}`]))
  for (const element of body.querySelectorAll('img, audio, video, source')) {
    const here = inside.get(element.getAttribute('src') ?? '')
    if (here !== undefined) element.setAttribute('src', here)
  }
  return body
}
function instantOf(iso: string): string {
  const when = new Date(iso)
  const at = Number.isNaN(when.getTime()) ? new Date() : when
  return `${at.toISOString().slice(0, 19)}Z`
}
function xhtmlDocument(title: string, lang: string, css: string, body: string): string {
  const language = said(lang)
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${language}" lang="${language}">
<head>
<meta charset="utf-8" />
<title>${said(title)}</title>
<link rel="stylesheet" type="text/css" href="${css}" />
</head>
<body>
${body}
</body>
</html>
`
}
const CONTAINER = `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="OEBPS/package.opf" media-type="application/oebps-package+xml" />
</rootfiles>
</container>
`
function navDocument(options: EpubOptions, parts: readonly Part[]): string {
  const items = parts.map((part) => {
    const marks = part.marks
      .map((mark) => `<li><a href="text/${part.file}#${said(mark.id)}">${said(mark.title)}</a></li>`)
      .join('\n')
    const nested = marks ? `\n<ol>\n${marks}\n</ol>\n` : ''
    return `<li><a href="text/${part.file}">${said(part.title)}</a>${nested}</li>`
  })
  const body = `<div id="write">
<nav epub:type="toc" id="toc">
<h1>${said(options.title)}</h1>
<ol>
${items.join('\n')}
</ol>
</nav>
</div>`
  return xhtmlDocument(options.title, options.lang, STYLESHEET, body)
}
function ncxDocument(options: EpubOptions, parts: readonly Part[]): string {
  const point = (order: number, title: string, src: string, nested: string): string =>
    `<navPoint id="navpoint-${order}" playOrder="${order}"><navLabel><text>${said(title)}</text></navLabel><content src="${src}" />${nested}</navPoint>`
  let order = 0
  const points = parts.map((part) => {
    const own = ++order
    const marks = part.marks.map((mark) => point(++order, mark.title, `text/${part.file}#${said(mark.id)}`, ''))
    return point(own, part.title, `text/${part.file}`, marks.join(''))
  })
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE ncx PUBLIC "-//NISO//DTD ncx 2005-1//EN" "http://www.daisy.org/z3986/2005/ncx-2005-1.dtd">
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head>
<meta name="dtb:uid" content="${said(options.identifier)}" />
<meta name="dtb:depth" content="2" />
</head>
<docTitle><text>${said(options.title)}</text></docTitle>
<navMap>
${points.join('\n')}
</navMap>
</ncx>
`
}
export function forReading(css: string): string {
  let out = ''
  let at = 0
  for (;;) {
    const start = css.indexOf('@media print', at)
    if (start < 0) return out + css.slice(at)
    const opened = css.indexOf('{', start)
    if (opened < 0) return out + css.slice(at)
    let depth = 1
    let scan = opened + 1
    while (scan < css.length && depth > 0) {
      const character = css[scan]
      if (character === '{') depth++
      else if (character === '}') depth--
      scan++
    }
    out += css.slice(at, start)
    at = scan
  }
}
interface ManifestItem {
  id: string
  href: string
  type: string
  nav?: boolean
  svg?: boolean
}
function packageDocument(options: EpubOptions, items: readonly ManifestItem[], spine: readonly string[]): string {
  const manifest = items
    .map((item) => {
      const properties = [item.nav ? 'nav' : '', item.svg ? 'svg' : ''].filter(Boolean).join(' ')
      const declared = properties ? ` properties="${properties}"` : ''
      return `<item id="${item.id}" href="${item.href}" media-type="${said(item.type)}"${declared} />`
    })
    .join('\n')
  const creator = options.author ? `\n<dc:creator>${said(options.author)}</dc:creator>` : ''
  return `<?xml version="1.0" encoding="utf-8"?>
<package version="3.0" unique-identifier="pub-id" xmlns="http://www.idpf.org/2007/opf">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="pub-id">${said(options.identifier)}</dc:identifier>
<dc:title>${said(options.title)}</dc:title>
<dc:language>${said(options.lang)}</dc:language>${creator}
<meta property="dcterms:modified">${instantOf(options.modified)}</meta>
</metadata>
<manifest>
${manifest}
</manifest>
<spine toc="ncx">
${spine.map((id) => `<itemref idref="${id}" />`).join('\n')}
</spine>
</package>
`
}
export async function toEpub(options: EpubOptions): Promise<Uint8Array> {
  const images = imagesOf(options.pictures)
  const sections = sectionsOf(bodyOf(options.body, images))
  crossLinked(sections)
  const parts = sections.map((section, index) => partOf(section, index, options.title))
  const items: ManifestItem[] = [
    { id: 'nav', href: 'nav.xhtml', type: XHTML_TYPE, nav: true },
    { id: 'ncx', href: 'toc.ncx', type: 'application/x-dtbncx+xml' },
    { id: 'css', href: STYLESHEET, type: 'text/css' },
    ...parts.map(({ file, svg }, index) => ({ id: `sec-${index + 1}`, href: `text/${file}`, type: XHTML_TYPE, svg })),
    ...images.map(({ id, href, type }) => ({ id, href, type })),
  ]
  const spine = parts.map((_part, index) => `sec-${index + 1}`)
  const entries: Entry[] = [
    { path: 'mimetype', body: MIMETYPE, stored: true },
    { path: 'META-INF/container.xml', body: CONTAINER },
    { path: 'OEBPS/package.opf', body: packageDocument(options, items, spine) },
    { path: 'OEBPS/nav.xhtml', body: navDocument(options, parts) },
    { path: 'OEBPS/toc.ncx', body: ncxDocument(options, parts) },
    { path: `OEBPS/${STYLESHEET}`, body: forReading(options.css) },
    ...parts.map(({ file, title, xhtml }) => ({
      path: `OEBPS/text/${file}`,
      body: xhtmlDocument(title, options.lang, `../${STYLESHEET}`, xhtml),
    })),
    ...images.map((image) => ({ path: `OEBPS/${image.path}`, body: image.bytes })),
  ]
  return zipOf(entries)
}
