import { documentTitle, frontMatterValue, lexMarkdown, type Wikilink, withoutComments } from '@orden/markdown'
import { calloutOf } from '@orden/markdown/callouts'
import { coverOf } from '@orden/markdown/cover'
import { stripFrontMatter } from '@orden/markdown/front-matter'
import { embedKind, embedWords, sizedAlt, withoutBlockIds } from '@orden/markdown/links'
import type { Block as Read, Item as ListItem, Paragraph, Word } from '@orden/markdown/tokens'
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
function spansOf(tokens: readonly Word[], marks: Marks = {}): Span[] {
  const out: Span[] = []
  let passing: string | null = null
  for (const token of tokens) {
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
    if (unseen(tag)) passing = VOID.test(name) || (name === 'svg' && /\/>\s*$/.test(token.raw)) ? null : name
    else if (name === 'br') out.push({ ...marks, text: '\n' })
    else if (name === 'img') out.push(...pictureOf(tag).map((one) => ({ ...marks, ...one })))
  }
  return out.filter((span) => span.text !== '' || span.picture !== undefined || span.note !== undefined).map(flowed)
}
function noteSpan(link: Wikilink, text: string, marks: Marks = {}): Span {
  if (!link.embed || embedKind(link.target) !== 'image') return { ...marks, text }
  const { alt, size } = embedWords(link.alias)
  return { ...marks, text: alt, picture: link.target, ...sizeOf(size) }
}
function spansOfToken(token: Word, marks: Marks): Span[] {
  const inner = (extra: Marks = {}) => spansOf('tokens' in token ? token.tokens : [], { ...marks, ...extra })
  switch (token.type) {
    case 'strong':
      return inner({ bold: true })
    case 'em':
      return inner({ italic: true })
    case 'del':
      return inner({ strike: true })
    case 'highlight':
      return inner(token.tone !== null ? { mark: true, tone: token.tone } : { mark: true })
    case 'superscript':
      return inner({ sup: true })
    case 'subscript':
      return inner({ sub: true })
    case 'link': {
      const spans = inner({ href: token.href })
      return spans.length ? spans : [{ ...marks, href: token.href, text: token.href }]
    }
    case 'image': {
      const { alt, size } = sizedAlt(token.text)
      const words = alt === '' ? (token.title ?? '') : alt
      return [{ ...marks, text: words, picture: token.href, ...sizeOf(size) }]
    }
    case 'codespan':
      return [{ ...marks, code: true, text: token.text }]
    case 'inlineMath':
      return [{ ...marks, maths: true, text: token.text, ...(token.display && { display: true }) }]
    case 'footnoteRef':
      return [{ ...marks, note: token.id, text: '' }]
    case 'wikilink':
      return [noteSpan(token.link, token.text, marks)]
    case 'br':
      return [{ ...marks, text: '\n' }]
    case 'words':
    case 'emoji':
    case 'hashtag':
      return [{ ...marks, text: token.text }]
    case 'done':
      return inner()
    case 'html':
    case 'checkbox':
    case 'lead':
    case 'place':
      return []
  }
}
const wordsOf = (spans: readonly Span[]): string => spans.map((span) => span.text).join('')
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
function itemOf(token: ListItem, notes: Footnote[]): Item {
  const own: Paragraph[] = []
  const under: Read[] = []
  for (const child of token.tokens) {
    if (child.type === 'text' || child.type === 'paragraph') {
      if (own.length) under.push(child)
      else own.push(child)
    } else under.push(child)
  }
  const [first, ...rest] = prose(own.flatMap(({ tokens }) => spansOf(tokens)))
  const lead = first?.kind === 'paragraph' ? first.spans : []
  const held = first && first.kind !== 'paragraph' ? [first, ...rest] : rest
  return {
    spans: lead,
    blocks: [...held, ...blocksOf(under, notes)],
    checked: token.task ? token.checked : null,
  }
}
function callout(blocks: Block[]): { label: string | null; blocks: Block[] } {
  const first = blocks[0]
  const found = first?.kind === 'paragraph' && calloutOf(wordsOf(first.spans))
  if (!found) return { label: null, blocks }
  let left = found.taken
  const spans = first.spans.flatMap((span) => {
    const cut = left
    left = Math.max(0, left - span.text.length)
    if (cut === 0) return [span]
    return cut < span.text.length ? [{ ...span, text: span.text.slice(cut) }] : []
  })
  const rest = spans.length ? [{ ...first, spans }, ...blocks.slice(1)] : blocks.slice(1)
  return { label: found.title || found.label, blocks: rest }
}
function blocksOf(tokens: readonly Read[], notes: Footnote[]): Block[] {
  const out: Block[] = []
  for (const token of tokens) {
    switch (token.type) {
      case 'space':
      case 'def':
      case 'abbrDef':
      case 'toc':
      case 'checkbox':
      case 'sourceLine':
      case 'gap':
      case 'row':
        break
      case 'footnoteDef':
        notes.push({ label: token.id, spans: spansOf(token.tokens) })
        break
      case 'heading': {
        out.push({ kind: 'heading', level: token.depth, spans: spansOf(token.tokens) })
        break
      }
      case 'paragraph':
        out.push(...prose(spansOf(token.tokens)))
        break
      case 'text': {
        const spans = spansOf(token.tokens)
        if (!spans.every(blank)) out.push(...prose(spans))
        break
      }
      case 'code': {
        out.push({ kind: 'code', language: token.lang?.trim() ?? '', code: token.text })
        break
      }
      case 'blockMath':
        out.push({ kind: 'maths', tex: token.text })
        break
      case 'embed':
        out.push({ kind: 'paragraph', spans: [noteSpan(token.link, token.text)] })
        break
      case 'blockquote': {
        const inside = callout(blocksOf(token.tokens, notes))
        out.push({ kind: 'quote', label: inside.label, blocks: inside.blocks })
        break
      }
      case 'list': {
        out.push({
          kind: 'list',
          ordered: token.ordered,
          start: token.start,
          items: token.items.map((item) => itemOf(item, notes)),
        })
        break
      }
      case 'table': {
        out.push({
          kind: 'table',
          align: token.align,
          head: token.header.map((cell) => spansOf(cell.tokens)),
          rows: token.rows.map((row) => row.map((cell) => spansOf(cell.tokens))),
        })
        break
      }
      case 'definitionList':
        out.push({
          kind: 'terms',
          entries: token.items.map((entry) => ({
            term: spansOf(entry.term),
            details: entry.details.map((detail) => spansOf(detail)),
          })),
        })
        break
      case 'hr':
        out.push({ kind: 'rule' })
        break
      case 'html': {
        const html = token.text
        if (PAGE_BREAK.test(html)) out.push({ kind: 'break' })
        for (const spans of paragraphsOf(html)) out.push({ kind: 'paragraph', spans })
        break
      }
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
export function titleMissing({ named, title, blocks: [first] }: Doc): boolean {
  return named && !(first?.kind === 'heading' && wordsOf(first.spans).trim() === title.trim())
}
function sizeOf(size: { width: number; height: number | null } | null): Pick<Span, 'width' | 'height'> {
  if (size === null) return {}
  return size.height ? { width: size.width, height: size.height } : { width: size.width }
}
export function picturesIn(doc: Doc): string[] {
  const found = new Set<string>()
  JSON.stringify(doc, (key, value: unknown) => {
    if (key === 'picture') found.add(String(value))
    return value
  })
  return [...found]
}
