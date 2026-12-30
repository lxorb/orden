import { lexed } from './block-lexer'
import { chartFigure } from './chart'
import { captionIn, languageIn } from './code'
import { keptWidths, withoutComments } from './comments'
import { type Cover, coverFigure, coverOf } from './cover'
import { stripFrontMatter } from './front-matter'
import { rowsOf } from './rows'
import { newlines as linesIn, sourceLines } from './source-lines'
import { attributeUrl, escape, escapeAll, pathHref, safeHref, safeSrc, unescaped } from './html'
import { ownMarkup } from './html-block'
import { blockAnchorsDrawn, blockMarksOff, headingRows, isNoteTarget, sizedAlt, withoutBlockIds } from './links'
import { wordTokens } from './inline'
import { type TagHref, tagDrawn } from './tags'
import {
  type Block,
  type Draw,
  type Drawers,
  drawing,
  type Links,
  type Cell,
  type Item,
  type Paragraph,
  type Table,
  type Word,
} from './tokens'
import { ownPicture } from './picture-tag'
import { headingAnchor } from './sections'
import { iframeCard, iframesAhead, webCard } from './web-embed'
import {
  type EmbeddedNote,
  type EmbedResolver,
  type Embeds,
  embedSink,
  type LinkResolver,
  type PictureResolver,
  wikilinks,
} from './wikilinks'
import { personOf } from './links'
import { collectAbbreviations, constructs } from './extensions'
import { cellWords, placed } from './cell'

export interface RenderOptions {
  footnotes?: boolean
  cover?: boolean | Cover
  escapeHtml?: boolean
  toc?: boolean
  code?: (code: string, language: string) => string | null
  blockAnchors?: boolean
  resolveLink?: LinkResolver
  resolveNoteHref?: (target: string) => string | null
  resolveNoteFrom?: (target: string, from: EmbeddedNote) => string | null
  from?: EmbeddedNote
  tagHref?: TagHref
  resolveEmbed?: EmbedResolver
  resolvePicture?: PictureResolver
  person?: (id: string) => boolean
  locale?: string
  headings?: Heading[]
  lines?: boolean
  rows?: boolean
}
export interface CodeBlock {
  language: string
  code: string
}
export interface Heading {
  level: number
  text: string
  id: string
}
const plainText = (html: string): string =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
const TOC_MARK = '<!--orden:toc-->'
function noteLink(href: string): { target: string; fragment: string } | null {
  const written = href.trim()
  if (!written || written.startsWith('/') || written.startsWith('#')) return null
  if (!isNoteTarget(written)) return null
  const link = localLink(written)
  return link?.target && NOTE_LINK.test(link.target) ? link : null
}
function localLink(href: string): { target: string; fragment: string } | null {
  const written = href.trim()
  if (!written || written.startsWith('#') || written.startsWith('//')) return null
  if (/^[a-z][a-z\d+.-]*:/i.test(written)) return null
  const hash = written.indexOf('#')
  const target = hash === -1 ? written : written.slice(0, hash)
  return { target, fragment: hash === -1 ? '' : attributeUrl(written.slice(hash)) }
}
const NOTE_LINK = /\.(md|markdown|mdown|mkd|canvas|pages|pdf)$/i
const LINE_BREAK = /^<br\s*\/?>$/i
const linksFrom = (resolve: LinkResolver, from: EmbeddedNote | undefined): LinkResolver =>
  from ? (link) => resolve(link, from) : resolve
const holdsWords = (one: Block): one is Paragraph => one.type === 'paragraph' || one.type === 'text'
const tickBox = (checked: boolean): string => `<input ${checked ? 'checked="" ' : ''}disabled="" type="checkbox">`
function listItem({ task, checked, tokens }: Item, draw: Draw): string {
  if (!task) return `<li>${draw.blocks(tokens)}</li>\n`
  const box = /(type="checkbox">) /
  const own = checked ? tokens.find(holdsWords) : undefined
  const words = ({ type, tokens }: Paragraph) => {
    const struck = `<span class="task-done">${draw.words(tokens)}</span>`
    return type === 'text' ? struck : `<p>${struck}</p>\n`
  }
  const drawn = tokens.map((one) => (one === own ? words(own) : draw.blocks([one]))).join('')
  return `<li class="task-list-item">${drawn.replace(box, '$1')}</li>\n`
}
function tableDrawn({ raw, align, header, rows }: Table, draw: Draw): string {
  const row = (cells: readonly Cell[], tag: string) => {
    const drawn = cells.map(({ tokens }, at) => {
      const side = align[at] ? ` align="${align[at]}"` : ''
      return `<${tag}${side}>${draw.words(tokens)}</${tag}>\n`
    })
    return `<tr>\n${drawn.join('')}</tr>\n`
  }
  const widths = keptWidths(raw, header.length)?.map((one) => (one ? `<col width="${one}">` : '<col>'))
  const columns = widths?.length ? `<colgroup>${widths.join('')}</colgroup>` : ''
  const body = rows.length ? `<tbody>${rows.map((one) => row(one, 'td')).join('')}</tbody>` : ''
  return `<div class="reading-table"><table>${columns}\n<thead>\n${row(header, 'th')}</thead>\n${body}</table>\n</div>`
}
const titled = (title: string | null | undefined): string => (title ? ` title="${escape(title)}"` : '')
const wrapped =
  (tag: string) =>
  ({ tokens }: { tokens: Word[] }, draw: Draw): string =>
    `<${tag}>${draw.words(tokens)}</${tag}>`
const nothing = () => ''
function renderer(options: RenderOptions, headings: Heading[], embeds: Embeds): Draw {
  const taken = new Map<string, number>()
  const drawers: Drawers = {
    ...constructs,
    ...wikilinks({
      embeds,
      ...(options.resolveLink ? { resolveLink: linksFrom(options.resolveLink, options.from) } : {}),
      ...(options.resolveEmbed ? { resolveEmbed: options.resolveEmbed } : {}),
      ...(options.resolvePicture ? { resolvePicture: options.resolvePicture } : {}),
    }),
    space: nothing,
    def: nothing,
    abbrDef: nothing,
    toc: () => `${TOC_MARK}\n`,
    hr: () => '<hr>\n',
    br: () => '<br>',
    sourceLine: ({ line }) => `<!--line ${line}-->`,
    gap: () => '<br>',
    row: ({ look, tokens }, draw) => `<p${look ? ` class="orden-${look}"` : ''}>${draw.words(tokens)}</p>\n`,
    lead: ({ text, box }) => text + (box === null ? '' : tickBox(box)),
    done: ({ tokens }, draw) => `<span class="task-done">${draw.words(tokens)}</span>`,
    place: ({ from, to }) => `<!--${from} ${to}-->`,
    checkbox: ({ checked }) => `${tickBox(checked)} `,
    words: ({ text }) => escape(text),
    emoji: ({ text }) => text,
    codespan: ({ text }) => `<code>${escapeAll(text)}</code>`,
    hashtag: ({ name }) => tagDrawn(name, options.tagHref),
    em: wrapped('em'),
    strong: wrapped('strong'),
    del: wrapped('del'),
    subscript: wrapped('sub'),
    superscript: wrapped('sup'),
    paragraph: ({ tokens }, draw) => `<p>${draw.words(tokens)}</p>\n`,
    text: ({ tokens }, draw) => draw.words(tokens),
    list({ ordered, start, items }, draw) {
      const tag = ordered ? 'ol' : 'ul'
      const from = ordered && start !== 1 ? ` start="${start}"` : ''
      return `<${tag}${from}>\n${items.map((item) => listItem(item, draw)).join('')}</${tag}>\n`
    },
    table: tableDrawn,
    link(token, draw) {
      const body = draw.words(token.tokens)
      const person = options.person ? personOf(token.href) : null
      if (person && options.person?.(person))
        return `<a class="mention is-link" href="${attributeUrl(token.href)}">${body}</a>`
      const from = options.from
      const nested = from && options.resolveNoteFrom ? localLink(token.href) : null
      const there = nested && from ? (options.resolveNoteFrom?.(nested.target, from) ?? null) : null
      const nestedHref = nested && there !== null ? pathHref(there) : null
      if (nested && nestedHref !== null)
        return `<a class="wikilink" href="${nestedHref}${nested.fragment}"${titled(token.title)}>${body}</a>`
      const resolve = options.resolveNoteHref
      const written = resolve ? noteLink(token.href) : null
      if (resolve && written) {
        const found = resolve(written.target)
        const foundHref = found === null ? null : pathHref(found)
        if (foundHref === null) return body
        return `<a href="${foundHref}${written.fragment}">${body}</a>`
      }
      const href = safeHref(token.href) ? attributeUrl(token.href) : ''
      if (!href) return body
      const bare = !token.raw.startsWith('[') || unescaped(token.text) === token.href
      return `<a${bare ? ' class="url"' : ''} href="${href}"${titled(token.title)}>${body}</a>`
    },
    image(token) {
      const card = webCard(token.href)
      if (card) return card
      const { alt, size } = sizedAlt(token.text)
      const found = options.resolvePicture?.(token.href, false, null) ?? token.href
      const src = safeSrc(token.href) ? attributeUrl(found) : ''
      if (!src) return escape(alt)
      const wide = size ? ` width="${String(size.width)}"` : ''
      const high = size?.height ? ` height="${String(size.height)}"` : ''
      return `<img src="${src}" alt="${escape(alt)}"${wide}${high}${titled(token.title)}>`
    },
    heading({ depth, text: written, tokens }, draw) {
      const body = draw.words(tokens)
      if (!options.toc) return `<h${depth}>${body}</h${depth}>\n`
      const text = plainText(body)
      const base = headingAnchor(written)
      let id = base
      for (let next = taken.get(base) ?? 1; taken.has(id); next++) {
        id = `${base}-${next}`
        taken.set(base, next + 1)
      }
      taken.set(id, taken.get(id) ?? 1)
      headings.push({ level: depth, text, id })
      return `<h${depth} id="${id}">${body}</h${depth}>\n`
    },
    code({ text, lang = '' }) {
      const info = lang.trim()
      const language = languageIn(info)
      if (language.toLowerCase() === 'chart') {
        const drawn = chartFigure(text, { locale: options.locale })
        if (drawn) return drawn
      }
      const named = language ? ` class="language-${escape(language)}"` : ''
      const plain = () => `<pre><code${named}>${escapeAll(text.replace(/\n$/, ''))}\n</code></pre>\n`
      return captioned(options.code?.(text, language) ?? plain(), captionIn(info))
    },
    html(token) {
      const written = options.escapeHtml ? token.text : blockMarksOff(token.text)
      const { tags, rest: text } = iframesAhead(written)
      const cards = tags.map((tag) => iframeCard(tag) ?? '').join('')
      if (text !== written && !text.trim()) return cards
      if (options.escapeHtml) return cards + (LINE_BREAK.test(text) ? '<br>' : (ownPicture(text) ?? escape(text)))
      return cards + ownMarkup(text)
    },
  }
  return drawing(drawers)
}
export { frontMatter, frontMatterList, frontMatterValue, stripFrontMatter } from './front-matter'
export const documentTitle = (source: string): string | null =>
  headingRows(source).find((one) => one.level === 1 && one.text)?.text ?? null
function captioned(html: string, caption: string): string {
  if (!caption || html.startsWith('<figure')) return html
  return `<figure class="code">
<figcaption>${escape(caption)}</figcaption>
${html}</figure>
`
}
export function codeBlocks(source: string): CodeBlock[] {
  const found: CodeBlock[] = []
  if (!source.includes('```') && !source.includes('~~~')) return found
  const look = (blocks: readonly Block[]) => {
    for (const block of blocks) {
      if (block.type === 'code') found.push({ language: languageIn(block.lang ?? ''), code: block.text })
      else if (block.type === 'blockquote') look(block.tokens)
      else if (block.type === 'list') for (const item of block.items) look(item.tokens)
    }
  }
  look(lexMarkdown(stripFrontMatter(source)))
  return found
}
export const lexMarkdown = (source: string): Block[] => lexed(source)
function inside(options: RenderOptions): RenderOptions {
  const rest = { ...options }
  delete rest.resolveEmbed
  delete rest.toc
  delete rest.cover
  delete rest.blockAnchors
  delete rest.lines
  delete rest.rows
  return rest
}
export function renderMarkdown(source: string, options: RenderOptions = {}): string {
  const headings: Heading[] = options.headings ?? []
  const embeds = embedSink()
  const draw = renderer(options, headings, embeds)
  const written = stripFrontMatter(source)
  const words = written.replace(/\r\n?/g, '\n')
  const names = new Map<number, string>()
  const body = withoutComments(withoutBlockIds(words, options.blockAnchors ? names : undefined), true)
  const tokens = lexed(body, { names, breaks: true, toc: options.toc === true })
  const first = linesIn(source.slice(0, source.length - written.length))
  const drawn = options.rows
    ? rowsOf(tokens, body, options.escapeHtml === true)
    : options.lines
      ? sourceLines(tokens, body, first)
      : tokens
  let html = draw.blocks(drawn)
  if (options.blockAnchors) html = blockAnchorsDrawn(html)
  html = markAbbreviations(html, collectAbbreviations(body))
  if (options.toc) {
    const contents = tableOfContents(headings)
    html = html.replace(TOC_MARK, () => contents)
  }
  const outer = options.resolvePicture
  embeds.sections.forEach((section, at) => {
    const embedded = renderMarkdown(section.text, {
      ...inside(options),
      ...(section.escapeHtml ? { escapeHtml: true } : {}),
      from: section.from,
      ...(outer
        ? {
            resolvePicture: (src: string, wikilink: boolean) => outer(src, wikilink, section.from),
          }
        : {}),
    })
    html = html.replace(embeds.marker(at), () => notesApart(embedded, at))
  })
  if (options.footnotes) {
    html = html.replace(
      /(?:<li id="fn-[\s\S]*?<\/li>\n?)+/g,
      (block) => `<section class="footnotes"><ol>${block}</ol></section>`,
    )
  }
  if (!options.cover) return html
  return coverFigure(options.cover === true ? coverFound(source, options) : options.cover) + html
}
export interface Defined {
  links: Links
  abbreviations: Map<string, string>
}
export type CellOptions = Pick<RenderOptions, 'escapeHtml' | 'person' | 'resolveLink' | 'resolvePicture' | 'tagHref'>
export function cellRenderer(options: CellOptions): (source: string, defined?: Defined) => string {
  const draw = renderer(options, [], embedSink())
  return (source, defined) => {
    const words = cellWords(source)
    const html = draw.words(placed(wordTokens(words.text, defined?.links), words))
    return defined ? markAbbreviations(html, defined.abbreviations) : html
  }
}
function coverFound(source: string, options: RenderOptions): Cover | null {
  const cover = coverOf(source)
  const found = cover && options.resolvePicture?.(cover.src, false, null)
  return cover && found ? { ...cover, src: found } : cover
}
function notesApart(html: string, at: number): string {
  const own = `e${at}-`
  return html
    .replace(/<li id="fn-/g, `<li id="${own}fn-`)
    .replace(/(<a class="footnote-back" href="#)fnref-/g, `$1${own}fnref-`)
    .replace(/(<sup class="footnote-ref" id=")fnref-([^"]*"><a href="#)fn-/g, `$1${own}fnref-$2${own}fn-`)
}
export function tableOfContents(headings: Heading[]): string {
  if (!headings.length) return ''
  const top = headings.reduce((least, heading) => Math.min(least, heading.level), Infinity)
  const out: string[] = ['<nav class="toc">', '<ul>']
  let depth = 0
  let last = top
  for (const heading of headings) {
    const wanted = heading.level > last ? depth + 1 : heading.level < last ? Math.max(0, heading.level - top) : depth
    while (depth < wanted) {
      out.push('<ul>')
      depth++
    }
    while (depth > wanted) {
      out.push('</li>', '</ul>')
      depth--
    }
    if (out.at(-1) !== '<ul>') out.push('</li>')
    out.push(`<li><a href="#${heading.id}">${escape(heading.text)}</a>`)
    last = heading.level
  }
  while (depth > 0) {
    out.push('</li>', '</ul>')
    depth--
  }
  out.push('</li>', '</ul>', '</nav>')
  return out.join('\n')
}
function markAbbreviations(html: string, terms: Map<string, string>): string {
  if (!terms.size) return html
  const pattern = [...terms.keys()]
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')
  const skip = /<(code|pre|abbr|script|style)\b[\s\S]*?<\/\1>|<[^>]+>|&[#\w]+;/g
  const word = new RegExp(`(?<![\\p{L}\\p{N}_])(${pattern})(?![\\p{L}\\p{N}_])`, 'gu')
  let out = ''
  let last = 0
  for (const match of html.matchAll(skip)) {
    out += text(html.slice(last, match.index))
    out += match[0]
    last = match.index + match[0].length
  }
  return out + text(html.slice(last))
  function text(chunk: string): string {
    return chunk.replace(word, (term) => `<abbr title="${escape(terms.get(term) ?? '')}">${term}</abbr>`)
  }
}
export { noteWithoutComments, withoutComments } from './comments'
export { MOST_EMS } from './engines'
export { findLinks, type FoundLink, type Wikilink } from './links'
export type { EmbeddedNote, PictureResolver } from './wikilinks'
