import { documentTitle, frontMatterValue, lexMarkdown, type Wikilink, withoutComments } from '@orden/markdown'
import { calloutOf } from '@orden/markdown/callouts'
import { coverOf } from '@orden/markdown/cover'
import { stripFrontMatter } from '@orden/markdown/front-matter'
import { embedKind, embedWords, shownText, sizedAlt, withoutBlockIds } from '@orden/markdown/links'
import type { Token, Tokens } from 'marked'
import { stemOf } from '../../files-out/src/api'
import { paragraphsOf, parsed, pictureOf, unseen } from './html-words'

export interface Span {
  text: string
  bold?: boolean
  italic?: boolean
  strike?: boolean
  code?: boolean
  mark?: boolean
  tone?: number
  sup?: boolean
  sub?: boolean
  href?: string
  picture?: string
  width?: number
  height?: number
  zoom?: number
  maths?: boolean
  display?: boolean
  note?: string
}
export type Align = 'left' | 'center' | 'right' | null
export interface Item {
  spans: Span[]
  blocks: Block[]
  checked: boolean | null
}
export interface Entry {
  term: Span[]
  details: Span[][]
}
export type Block =
  | { kind: 'heading'; level: number; spans: Span[] }
  | { kind: 'paragraph'; spans: Span[] }
  | { kind: 'code'; language: string; code: string }
  | { kind: 'maths'; tex: string }
  | { kind: 'quote'; label: string | null; blocks: Block[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Item[] }
  | { kind: 'table'; align: Align[]; head: Span[][]; rows: Span[][][] }
  | { kind: 'terms'; entries: Entry[] }
  | { kind: 'rule' }
  | { kind: 'break' }
interface Footnote {
  label: string
  spans: Span[]
}
export interface Doc {
  title: string
  named: boolean
  author: string | null
  lang: string
  date: string | null
  blocks: Block[]
  notes: Footnote[]
}
const PAGE_BREAK = /page-break-(?:after|before)\s*:\s*always/i
type Marks = Omit<Span, 'text'>
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/
const flowed = (span: Span): Span =>
  span.text === '\n' || span.display === true ? span : { ...span, text: span.text.replace(/[ \t]*\n[ \t]*/gu, '\n') }
function spansOf(tokens: readonly Token[] | undefined, marks: Marks = {}): Span[] {
  const out: Span[] = []
  let passing: string | null = null
  for (const token of tokens ?? []) {
    if (token.type !== 'html') {
      if (passing === null) for (const span of spansOfToken(token, marks)) out.push(span)
      continue
    }
    if (passing !== null) {
      if (/^<\/([a-z][\w-]*)/i.exec(token.raw.trim())?.[1]?.toLowerCase() === passing) passing = null
      continue
    }
    const tag = parsed(token.raw).firstElementChild
    if (!tag) continue
    const name = tag.localName
    if (unseen(tag)) passing = VOID.test(name) ? null : name
    else if (name === 'br') out.push({ ...marks, text: '\n' })
    else if (name === 'img') out.push(...pictureOf(tag).map((one) => ({ ...marks, ...one })))
  }
  return out.filter((span) => span.text !== '' || span.picture !== undefined || span.note !== undefined).map(flowed)
}
function spansOfToken(token: Token, marks: Marks): Span[] {
  const inner = (extra: Marks = {}) => spansOf((token as Tokens.Generic).tokens, { ...marks, ...extra })
  switch (token.type) {
    case 'strong':
      return inner({ bold: true })
    case 'em':
      return inner({ italic: true })
    case 'del':
      return inner({ strike: true })
    case 'highlight':
      return inner(typeof token.tone === 'number' ? { mark: true, tone: token.tone } : { mark: true })
    case 'superscript':
      return inner({ sup: true })
    case 'subscript':
      return inner({ sub: true })
    case 'link': {
      const link = token as Tokens.Link
      const spans = spansOf(link.tokens, { ...marks, href: link.href })
      return spans.length ? spans : [{ ...marks, href: link.href, text: link.href }]
    }
    case 'image': {
      const image = token as Tokens.Image
      const { alt, size } = sizedAlt(image.text)
      const words = alt === '' ? (image.title ?? '') : alt
      return [{ ...marks, text: words, picture: image.href, ...sizeOf(size) }]
    }
    case 'codespan':
      return [{ ...marks, code: true, text: (token as Tokens.Codespan).text }]
    case 'inlineMath':
      return [
        { ...marks, maths: true, text: String(token.text ?? ''), ...(token.display === true && { display: true }) },
      ]
    case 'footnoteRef':
      return [{ ...marks, note: String(token.id ?? ''), text: '' }]
    case 'wikilink':
    case 'embed': {
      const link = token.link as Wikilink | undefined
      if (link?.embed === true && embedKind(link.target) === 'image') {
        const { alt: named, size } = embedWords(link.alias)
        return [{ ...marks, text: named, picture: link.target, ...sizeOf(size) }]
      }
      return [{ ...marks, text: link ? shownText(link) : token.raw }]
    }
    case 'br':
      return [{ ...marks, text: '\n' }]
    case 'text':
    case 'escape':
    case 'emoji': {
      const nested = (token as Tokens.Generic).tokens
      if (nested?.length) return spansOf(nested, marks)
      const text = String((token as Tokens.Generic).text ?? '')
      return [{ ...marks, text }]
    }
    default: {
      const nested = (token as Tokens.Generic).tokens
      if (nested?.length) return spansOf(nested, marks)
      const text: unknown = (token as Tokens.Generic).text
      return typeof text === 'string' ? [{ ...marks, text }] : []
    }
  }
}
const blank = (span: Span): boolean =>
  !span.text.trim() && span.picture === undefined && span.note === undefined && span.maths !== true
function prose(spans: Span[]): Block[] {
  if (!spans.some((span) => span.display === true)) return spans.length ? [{ kind: 'paragraph', spans }] : []
  const out: Block[] = []
  let run: Span[] = []
  const close = () => {
    if (!run.every(blank)) out.push({ kind: 'paragraph', spans: run })
    run = []
  }
  for (const span of spans) {
    if (span.display !== true) run.push(span)
    else {
      close()
      out.push({ kind: 'maths', tex: span.text })
    }
  }
  close()
  return out
}
function itemOf(token: Tokens.ListItem, notes: Footnote[]): Item {
  const own: Token[] = []
  const under: Token[] = []
  for (const child of token.tokens) {
    if (child.type === 'text' || child.type === 'paragraph') {
      if (own.length) under.push(child)
      else own.push(child)
    } else under.push(child)
  }
  const [first, ...rest] = prose(spansOf(own))
  const lead = first?.kind === 'paragraph' ? first.spans : []
  const held = first && first.kind !== 'paragraph' ? [first, ...rest] : rest
  return {
    spans: lead,
    blocks: [...held, ...blocksOf(under, notes)],
    checked: token.task ? token.checked === true : null,
  }
}
const alignOf = (value: string | null | undefined): Align =>
  value === 'left' || value === 'center' || value === 'right' ? value : null
function callout(blocks: Block[]): { label: string | null; blocks: Block[] } {
  const first = blocks[0]
  if (first?.kind !== 'paragraph') return { label: null, blocks }
  if (!first.spans.length) return { label: null, blocks }
  const shown = first.spans.map((span) => span.text).join('')
  const found = calloutOf(shown)
  if (!found) return { label: null, blocks }
  const spans: Span[] = []
  let left = found.taken
  for (const span of first.spans) {
    if (left <= 0) {
      spans.push(span)
      continue
    }
    if (span.text.length <= left) {
      left -= span.text.length
      continue
    }
    spans.push({ ...span, text: span.text.slice(left) })
    left = 0
  }
  const rest = spans.length ? [{ ...first, spans }, ...blocks.slice(1)] : blocks.slice(1)
  return { label: found.title || found.label, blocks: rest }
}
function blocksOf(tokens: readonly Token[], notes: Footnote[]): Block[] {
  const out: Block[] = []
  for (const token of tokens) {
    switch (token.type) {
      case 'space':
      case 'def':
      case 'abbrDef':
        break
      case 'footnoteDef':
        notes.push({
          label: String(token.id ?? ''),
          spans: spansOf(token.tokens),
        })
        break
      case 'heading': {
        const heading = token as Tokens.Heading
        out.push({ kind: 'heading', level: heading.depth, spans: spansOf(heading.tokens) })
        break
      }
      case 'paragraph':
        out.push(...prose(spansOf((token as Tokens.Paragraph).tokens)))
        break
      case 'text': {
        const spans = spansOf((token as Tokens.Generic).tokens)
        if (spans.length) out.push(...prose(spans))
        else if (String((token as Tokens.Generic).text ?? '').trim()) {
          out.push({ kind: 'paragraph', spans: [{ text: String((token as Tokens.Generic).text) }] })
        }
        break
      }
      case 'code': {
        const fence = token as Tokens.Code
        out.push({ kind: 'code', language: fence.lang?.trim() ?? '', code: fence.text })
        break
      }
      case 'blockMath':
        out.push({ kind: 'maths', tex: String(token.text ?? '') })
        break
      case 'embed': {
        const link = token.link as Wikilink | undefined
        if (!link) break
        const { alt: named, size } = embedWords(link.alias)
        out.push({
          kind: 'paragraph',
          spans: [
            embedKind(link.target) === 'image'
              ? { text: named, picture: link.target, ...sizeOf(size) }
              : { text: shownText(link) },
          ],
        })
        break
      }
      case 'blockquote': {
        const quote = token as Tokens.Blockquote
        const inside = callout(blocksOf(quote.tokens, notes))
        out.push({ kind: 'quote', label: inside.label, blocks: inside.blocks })
        break
      }
      case 'list': {
        const list = token as Tokens.List
        out.push({
          kind: 'list',
          ordered: list.ordered,
          start: typeof list.start === 'number' ? list.start : 1,
          items: list.items.map((item) => itemOf(item, notes)),
        })
        break
      }
      case 'table': {
        const table = token as Tokens.Table
        out.push({
          kind: 'table',
          align: table.align.map(alignOf),
          head: table.header.map((cell) => spansOf(cell.tokens)),
          rows: table.rows.map((row) => row.map((cell) => spansOf(cell.tokens))),
        })
        break
      }
      case 'definitionList':
        out.push({
          kind: 'terms',
          entries: (token.items as { term: Token[]; details: Token[][] }[]).map((entry) => ({
            term: spansOf(entry.term),
            details: entry.details.map((detail) => spansOf(detail)),
          })),
        })
        break
      case 'hr':
        out.push({ kind: 'rule' })
        break
      case 'html': {
        const html = String((token as Tokens.Generic).text ?? '')
        if (PAGE_BREAK.test(html)) out.push({ kind: 'break' })
        for (const spans of paragraphsOf(html)) out.push({ kind: 'paragraph', spans })
        break
      }
      default:
        out.push(...prose(spansOf((token as Tokens.Generic).tokens)))
        break
    }
  }
  return out
}
export const titleOf = (source: string, name: string): string =>
  frontMatterValue(source, 'title') ?? documentTitle(source) ?? stemOf(name)
export function documentOf(source: string, name: string): Doc {
  const notes: Footnote[] = []
  const body = withoutComments(withoutBlockIds(stripFrontMatter(source)))
  const cover = coverOf(source)
  const banner: Block[] = cover ? [{ kind: 'paragraph', spans: [{ text: '', picture: cover.src }] }] : []
  const blocks = [...banner, ...blocksOf(lexMarkdown(body), notes)]
  return {
    title: titleOf(source, name),
    named: frontMatterValue(source, 'title') !== null || documentTitle(source) !== null,
    author: frontMatterValue(source, 'author'),
    lang: frontMatterValue(source, 'lang') ?? 'en',
    date: frontMatterValue(source, 'date'),
    blocks,
    notes,
  }
}
function sizeOf(size: { width: number; height: number | null } | null): Pick<Span, 'width' | 'height'> {
  if (size === null) return {}
  return size.height ? { width: size.width, height: size.height } : { width: size.width }
}
export interface Size {
  width: number
  height: number
}
export function sizedPicture(natural: Size, span: Span): Size {
  if (span.width && span.height) return { width: span.width, height: span.height }
  if (span.width) {
    return { width: span.width, height: Math.round((natural.height * span.width) / natural.width) }
  }
  if (span.height) {
    return {
      width: Math.round((natural.width * span.height) / natural.height),
      height: span.height,
    }
  }
  if (span.zoom) {
    const scale = span.zoom / 100
    return { width: Math.round(natural.width * scale), height: Math.round(natural.height * scale) }
  }
  return natural
}
export function picturesIn(doc: Doc): string[] {
  const found = new Set<string>()
  JSON.stringify(doc, (key, value: unknown) => {
    if (key === 'picture') found.add(String(value))
    return value
  })
  return [...found]
}
