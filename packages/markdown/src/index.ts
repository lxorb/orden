import { Marked, Renderer, type Tokenizer } from 'marked'
import { backpedal } from './backpedal'
import type { Token, Tokens } from 'marked'
import { chartFigure } from './chart'
import { captionIn, languageIn } from './code'
import { type PropertiesMode, propertiesSource, propertiesTable, readProperties } from './properties'
import { keptWidths, withoutComments } from './comments'
import { type Cover, coverFigure, coverOf } from './cover'
import { stripFrontMatter } from './front-matter'
import { newlines as linesIn, sourceLines } from './source-lines'
import { attributeUrl, escape, pathHref, safeHref, safeSrc } from './html'
import { htmlBlockCard, ownMarkup } from './html-block'
import {
  blockAnchorsDrawn,
  blockMarksOff,
  blockIdsAnchored,
  isNoteTarget,
  sizedAlt,
  slugify,
  withoutBlockIds,
} from './links'
import { firstStart, lineStart, matchesAt } from './starts'
import { hashtags, type TagHref, WORTH_REMEMBERING } from './tags'
import { ownPicture } from './picture-tag'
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
import {
  abbreviations,
  callouts,
  collectAbbreviations,
  definitionLists,
  emoji,
  footnotes,
  highlight,
  maths,
  scripts,
} from './extensions'
import { noSetextHeadings, picturesAsWords } from './blocks'
import { cellWords, place, placed } from './cell'

export interface RenderOptions {
  footnotes?: boolean
  properties?: PropertiesMode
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
  locale?: string
  headings?: Heading[]
  lines?: boolean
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
const defaults = Renderer.prototype as Renderer
const TOC_MARK = '<!--orden:toc-->'
const TOC_AT = /\[toc\][ \t]*(?=\r?\n|$)/iy
const TOC_NEEDLES = ['c]', 'C]']
const TOC_OPEN = 3
function tocLine(src: string, at: number): number | null {
  const open = at - TOC_OPEN
  if (open < 0) return null
  const line = lineStart(src, open, { orString: true })
  return line !== null && matchesAt(TOC_AT, src, open) ? line : null
}
const toc = {
  name: 'toc',
  level: 'block' as const,
  start: (src: string) => firstStart(src, TOC_NEEDLES, tocLine),
  tokenizer(src: string) {
    const match = /^\[toc\][ \t]*(?:\r?\n+|$)/i.exec(src)
    return match ? { type: 'toc', raw: match[0] } : undefined
  },
  renderer: () => `${TOC_MARK}\n`,
}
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
const AN_ESCAPE = /\\([!-/:-@[-`{-~])/g
const PUNCTUATION = /^[!-/:-@[-`{-~]$/
const SCHEME = /^(?:(?:[hH][tT][tT][pP][sS]?|[fF][tT][pP]):\/\/|www\.)/
const MAIL_RUNS = new WeakMap<Token[], { from: number; to: number }>()
const inMail = (code: number): boolean =>
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 90) ||
  (code >= 97 && code <= 122) ||
  code === 46 ||
  code === 95 ||
  code === 43 ||
  code === 45
function mailAhead(src: string, tokens: Token[] | undefined): boolean {
  if (!inMail(src.charCodeAt(0))) return false
  const known = tokens ? MAIL_RUNS.get(tokens) : undefined
  let end = 1
  if (known && src.length <= known.from && src.length > known.to) end = src.length - known.to
  else {
    while (end < src.length && inMail(src.charCodeAt(end))) end++
    if (tokens && src.length >= WORTH_REMEMBERING) {
      MAIL_RUNS.set(tokens, { from: src.length, to: src.length - end })
    }
  }
  return src.charCodeAt(end) === 64
}
function addressToken(this: Tokenizer, src: string, tokens: Token[] | undefined): Tokens.Link | undefined {
  if (!SCHEME.test(src) && !mailAhead(src, tokens)) return undefined
  const found = this.rules.inline.url.exec(src)
  if (!found) return undefined
  const mail = found[2] === '@'
  const raw = mail ? found[0] : backpedal(found[0])
  const href = mail ? `mailto:${raw}` : found[1] === 'www.' ? `http://${raw}` : raw
  return { type: 'link', raw, text: raw, href, tokens: [{ type: 'text', raw, text: raw }] }
}
function doubledTilde(src: string): false | undefined {
  return src.startsWith('~~') ? false : undefined
}
function bareAddress(this: Tokenizer, src: string, tokens?: Token[]): Tokens.Link | undefined {
  const token = addressToken.call(this, src, tokens)
  if (!token) return undefined
  const ends = token.raw.endsWith('\\') && PUNCTUATION.test(src[token.raw.length] ?? '') ? 1 : 0
  const raw = token.raw.slice(0, token.raw.length - ends)
  const text = token.text.slice(0, token.text.length - ends).replace(AN_ESCAPE, '$1')
  return {
    ...token,
    raw,
    text,
    href: token.href.slice(0, token.href.length - ends).replace(AN_ESCAPE, '$1'),
    tokens: [{ type: 'text', raw: text, text }],
  }
}
const LINE_BREAK = /^<br\s*\/?>$/i
const linksFrom = (resolve: LinkResolver, from: EmbeddedNote | undefined): LinkResolver =>
  from ? (link) => resolve(link, from) : resolve
function renderer(options: RenderOptions, headings: Heading[], embeds: Embeds) {
  const marked = new Marked({ gfm: true, breaks: false })
  marked.use(
    noSetextHeadings,
    picturesAsWords,
    maths,
    highlight,
    scripts,
    emoji,
    footnotes,
    callouts,
    definitionLists,
    abbreviations,
  )
  marked.use(
    wikilinks({
      embeds,
      ...(options.resolveLink ? { resolveLink: linksFrom(options.resolveLink, options.from) } : {}),
      ...(options.resolveEmbed ? { resolveEmbed: options.resolveEmbed } : {}),
      ...(options.resolvePicture ? { resolvePicture: options.resolvePicture } : {}),
    }),
  )
  marked.use(hashtags(options.tagHref))
  marked.use({ tokenizer: { url: bareAddress, del: doubledTilde } })
  const taken = new Map<string, number>()
  marked.use({
    renderer: {
      listitem(token: Tokens.ListItem) {
        const html = defaults.listitem.call(this, token)
        if (!token.task) return html
        const classes = token.checked ? 'task-list-item is-done' : 'task-list-item'
        return html.replace(/^<li>/, `<li class="${classes}">`).replace(/(type="checkbox">) /, '$1')
      },
      link(token: Tokens.Link) {
        const body = this.parser.parseInline(token.tokens)
        const from = options.from
        const nested = from && options.resolveNoteFrom ? localLink(token.href) : null
        const there = nested && from ? (options.resolveNoteFrom?.(nested.target, from) ?? null) : null
        const nestedHref = nested && there !== null ? pathHref(there) : null
        if (nested && nestedHref !== null) {
          const title = token.title ? ` title="${escape(token.title)}"` : ''
          return `<a class="wikilink" href="${nestedHref}${nested.fragment}"${title}>${body}</a>`
        }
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
        const bare = !token.raw.startsWith('[') || token.text.replace(AN_ESCAPE, '$1') === token.href
        const attributes = [bare ? ' class="url"' : '', ` href="${href}"`]
        if (token.title) attributes.push(` title="${escape(token.title)}"`)
        return `<a${attributes.join('')}>${body}</a>`
      },
      image(token: Tokens.Image) {
        const card = webCard(token.href)
        if (card) return card
        const { alt, size } = sizedAlt(this.parser.parseInline(token.tokens, this.parser.textRenderer))
        const found = options.resolvePicture?.(token.href, false, null) ?? token.href
        const src = safeSrc(token.href) ? attributeUrl(found) : ''
        if (!src) return escape(alt)
        const attributes = [` src="${src}"`, ` alt="${escape(alt)}"`]
        if (size) attributes.push(` width="${String(size.width)}"`)
        if (size?.height) attributes.push(` height="${String(size.height)}"`)
        if (token.title) attributes.push(` title="${escape(token.title)}"`)
        return `<img${attributes.join('')}>`
      },
      table(token: Tokens.Table) {
        const drawn = defaults.table.call(this, token)
        const widths = keptWidths(token.raw, token.header.length)
        const columns = widths?.map((one) => (one ? `<col width="${one}">` : '<col>')).join('')
        const sized = columns ? drawn.replace('<table>', `<table><colgroup>${columns}</colgroup>`) : drawn
        return `<div class="reading-table">${sized}</div>`
      },
      heading(token: Tokens.Heading) {
        const html = defaults.heading.call(this, token)
        if (!options.toc) return html
        const text = plainText(html)
        const base = slugify(text)
        const seen = taken.get(base) ?? 0
        taken.set(base, seen + 1)
        const id = seen ? `${base}-${seen}` : base
        headings.push({ level: token.depth, text, id })
        return html.replace(/^<h(\d)>/, `<h$1 id="${id}">`)
      },
      code(token: Tokens.Code) {
        const info = token.lang?.trim() ?? ''
        const language = languageIn(info)
        if (language.toLowerCase() === 'chart') {
          const drawn = chartFigure(token.text, { locale: options.locale })
          if (drawn) return drawn
        }
        const custom = options.code?.(token.text, language)
        return captioned(custom ?? defaults.code.call(this, token), captionIn(info))
      },
      text(token: Tokens.Text | Tokens.Escape) {
        return defaults.text.call(this, 'escaped' in token ? { ...token, escaped: false } : token)
      },
      html(token: Tokens.HTML | Tokens.Tag) {
        const written = options.escapeHtml ? token.text : blockMarksOff(token.text)
        const { tags, rest: text } = iframesAhead(written)
        const cards = tags.map((tag) => iframeCard(tag) ?? '').join('')
        if (text !== written && !text.trim()) return cards
        if (options.escapeHtml) return cards + (LINE_BREAK.test(text) ? '<br>' : (ownPicture(text) ?? escape(text)))
        return cards + (htmlBlockCard(text) ?? ownMarkup(text))
      },
    },
  })
  if (options.toc) marked.use({ extensions: [toc] })
  return marked
}
const trusting = renderer({}, [], embedSink())
const publishing = renderer({ escapeHtml: true }, [], embedSink())
export { frontMatter, frontMatterList, frontMatterValue, stripFrontMatter } from './front-matter'
export const documentTitle = (source: string): string | null =>
  /^#\s+(.+)$/m.exec(stripFrontMatter(source))?.[1]?.trim() ?? null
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
  void trusting.walkTokens(trusting.lexer(stripFrontMatter(source)), (token) => {
    if (token.type !== 'code') return
    const fence = token as Tokens.Code
    found.push({ language: languageIn(fence.lang ?? ''), code: fence.text })
  })
  return found
}
export const lexMarkdown = (source: string): Token[] => trusting.lexer(source)
const needsOwn = (options: RenderOptions): boolean =>
  options.toc === true ||
  options.lines === true ||
  options.code !== undefined ||
  options.resolveLink !== undefined ||
  options.resolveNoteHref !== undefined ||
  options.resolveNoteFrom !== undefined ||
  options.tagHref !== undefined ||
  options.resolveEmbed !== undefined ||
  options.resolvePicture !== undefined ||
  options.headings !== undefined ||
  options.locale !== undefined
function inside(options: RenderOptions): RenderOptions {
  const rest = { ...options }
  delete rest.resolveEmbed
  delete rest.toc
  delete rest.cover
  delete rest.blockAnchors
  delete rest.lines
  return rest
}
function anchored(words: string): string {
  const cut = withoutComments(withoutBlockIds(words))
  let tokens: Token[]
  try {
    tokens = lexMarkdown(cut)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return withoutBlockIds(words)
  }
  const lines: (boolean | Set<string>)[] = []
  let above: boolean | Set<string> = false
  const newlines = (text: string) => text.split('\n').length - 1
  const read = cut.replace(/\r\n|\r/g, '\n')
  let at = 0
  let line = 0
  for (const token of tokens) {
    const whole = read.indexOf(token.raw, at)
    const raw = whole === -1 ? (token.raw.split('\n')[0] ?? '') : token.raw
    const from = whole === -1 ? read.indexOf(raw, at) : whole
    if (from === -1) continue
    line += newlines(read.slice(at, from))
    while (lines.length < line) lines.push(false)
    const here: boolean | Set<string> =
      token.type === 'space'
        ? above
        : token.type === 'paragraph' || token.type === 'table'
          ? true
          : token.type === 'list' || token.type === 'blockquote'
            ? leafLines(token)
            : false
    if (token.type !== 'space') above = here
    const last = line + newlines(raw) - (raw.endsWith('\n') ? 1 : 0)
    for (let one = lines.length; one <= last; one++) lines.push(here)
    line += newlines(raw)
    at = from + raw.length
  }
  return blockIdsAnchored(words, (line, kept) => {
    const here = lines[line] ?? above
    if (NO_ANCHOR.test(kept)) return false
    if (typeof here === 'boolean') return here
    const said = kept.trim()
    return said === '' || [...here].some((one) => said.endsWith(one))
  })
}
const NO_ANCHOR = /^\s*(?:>\s*)*(?:\[!|\*\[)/
function leafLines(token: Token): Set<string> {
  const out = new Set<string>()
  const walk = (one: Token) => {
    if (one.type === 'paragraph' || one.type === 'text') {
      for (const line of one.raw.split('\n')) if (line.trim()) out.add(line.trim())
      return
    }
    const inside = one as { tokens?: Token[]; items?: Token[] }
    for (const child of inside.tokens ?? inside.items ?? []) walk(child)
  }
  walk(token)
  return out
}
function parsedOrPlain(marked: Marked, body: string): string {
  try {
    return marked.parse(body, { async: false, breaks: true })
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return `<p>${escape(body)}</p>\n`
  }
}
export function renderMarkdown(source: string, options: RenderOptions = {}): string {
  const headings: Heading[] = options.headings ?? []
  const embeds = embedSink()
  const marked = needsOwn(options) ? renderer(options, headings, embeds) : options.escapeHtml ? publishing : trusting
  const words = stripFrontMatter(source)
  const body = withoutComments(options.blockAnchors ? anchored(words) : withoutBlockIds(words), true)
  if (options.lines) marked.use(sourceLines(body, linesIn(source.slice(0, source.length - words.length))))
  let html = parsedOrPlain(marked, body)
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
  if (options.properties === 'properties') {
    const rows = readProperties(source)
    html = (rows === null ? propertiesSource(source) : propertiesTable(rows)) + html
  } else if (options.properties === 'source') {
    html = propertiesSource(source) + html
  }
  if (!options.cover) return html
  return coverFigure(options.cover === true ? coverFound(source, options) : options.cover) + html
}
export interface Defined {
  links: Record<string, { href: string }>
  abbreviations: Map<string, string>
}
export type CellOptions = Pick<RenderOptions, 'escapeHtml' | 'resolveLink' | 'resolvePicture' | 'tagHref'>
export function cellRenderer(options: CellOptions): (source: string, defined?: Defined) => string {
  const marked = renderer(options, [], embedSink())
  marked.use(place)
  return (source, defined) => {
    const words = cellWords(source)
    const lexer = new marked.Lexer(marked.defaults)
    if (defined) lexer.tokens.links = defined.links
    try {
      const tokens = placed(lexer.inlineTokens(words.text), words)
      const html = marked.Parser.parseInline(tokens, marked.defaults)
      return defined ? markAbbreviations(html, defined.abbreviations) : html
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      return escape(source)
    }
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
