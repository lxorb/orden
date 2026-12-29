import { readHighlight } from './highlights'
import { attributeText } from './html'
import { ownMarkup } from './html-block'
import { columnOf, indentOf, LIST_ITEM, offsetAt } from './lead'
import { BLOCK_ID, blockSpan, headingRows, idOf, type Row, rowsOf, slugify, type Wikilink } from './links'
import { codeSaid, DEEPEST, nameOf, type Piece, wordParser } from './word-grammar'

const SAYS_NOTHING = /Mark$|^(?:Comment|ProcessingInstruction|FootnoteRef|PercentComment)$/
export const headingAnchor = (text: string): string => slugify(headingWords(text))
export function headingWords(text: string): string {
  const plain = (from: number, to: number): string => attributeText(text.slice(from, to))
  const said = (pieces: readonly Piece[], from: number, to: number, depth: number): string => {
    let out = ''
    let at = from
    for (const piece of pieces) {
      if (nameOf(piece) === 'Entity') continue
      const before = plain(at, piece.from)
      out +=
        (nameOf(piece) === 'FootnoteRef' ? before.trimEnd() : before) +
        (depth > DEEPEST ? plain(piece.from, piece.to) : shown(piece, depth + 1))
      at = piece.to
    }
    return out + plain(at, to)
  }
  const shown = (piece: Piece, depth: number): string => {
    const { from, to, children = [] } = piece
    const name = nameOf(piece)
    const raw = text.slice(from, to)
    if (SAYS_NOTHING.test(name)) return ''
    if (name === 'HTMLTag') return ownMarkup(raw).startsWith('&lt;') ? raw : ''
    if (name === 'Escape') return raw.slice(1)
    if (name === 'InlineMath') return text.slice(children[0]?.to, children[1]?.from)
    if (name === 'InlineCode') return codeSaid(text.slice(children[0]?.to, children.at(-1)?.from))
    if (name === 'Highlight') {
      const [open, closes] = [children[0]?.to ?? from, children.at(-1)?.from ?? to]
      return said(children.slice(1, -1), open + readHighlight(text.slice(open, closes)).from, closes, depth)
    }
    if (name !== 'Link' && name !== 'Image') return said(children, from, to, depth)
    const close = children.findIndex((one, at) => at > 0 && nameOf(one) === 'LinkMark')
    const [first, last] = [children[0]?.to ?? from, children[close]?.from ?? to]
    const words = said(children.slice(1, close), first, last, depth)
    return close < children.length - 1 ? words : plain(from, first) + words + plain(last, to)
  }
  return said(wordParser.parseInline(text, 0), 0, text.length, 1)
}
export function namesHeading(wanted: string): (text: string) => boolean {
  const needle = wanted.trim().toLowerCase()
  const anchors = [slugify(wanted), headingAnchor(wanted)]
  return (text) =>
    text.toLowerCase() === needle || anchors.includes(slugify(text)) || anchors.includes(headingAnchor(text))
}
export function headingNamed(headings: readonly { text: string }[], wanted: string): number {
  const said = headings.findIndex((one) => one.text === wanted.trim())
  const named = namesHeading(wanted)
  return said === -1 ? headings.findIndex((one) => named(one.text)) : said
}
export function sectionOf(source: string, link: Pick<Wikilink, 'heading' | 'block'>): string | null {
  if (link.block !== null) return blockSection(source, link.block)?.text ?? null
  if (link.heading !== null) return headingSection(source, link.heading)
  return source
}
function headingSection(source: string, wanted: string): string | null {
  const all = headingRows(source)
  const at = headingNamed(all, wanted)
  const start = all[at]
  if (!start) return null
  const end = all.slice(at + 1).find((one) => one.level <= start.level)
  return source.split('\n').slice(start.line, end?.line).join('\n').trimEnd()
}
export function sectionLine(source: string, link: Pick<Wikilink, 'heading' | 'block'>): number | null {
  return link.block === null ? null : (blockSection(source, link.block)?.from ?? null)
}
function blockSection(source: string, wanted: string): { from: number; text: string } | null {
  const rows = rowsOf(source)
  const named = rows.find((row) => idOf(row) === wanted)
  if (!named) return null
  const { first, last, indent } = blockSpan(rows, named.line)
  const block = rows.slice(first, last + 1).map((row) => (row === named ? row.text.replace(BLOCK_ID, '') : row.text))
  return { from: first, text: unindented(block, rows, first, indent) }
}
function unindented(block: string[], rows: readonly Row[], first: number, indent: number): string {
  const least = block.filter((line) => line.trim()).reduce((most, line) => Math.min(most, indentOf(line)), Infinity)
  let cut = indent > 0 ? indentOf(block[0] ?? '') : 0
  if (indent === 0 && least >= 4) {
    const column = itemColumn(rows, first)
    cut = least >= column && least < column + 4 ? least : column
  }
  return block
    .map((line) => withoutColumns(line, cut))
    .join('\n')
    .trimEnd()
}
function itemColumn(rows: readonly Row[], at: number): number {
  const indent = indentOf(rows[at]?.text ?? '')
  if (!indent) return 0
  for (let above = at - 1; above >= 0; above--) {
    const line = rows[above]?.text ?? ''
    if (!line.trim()) continue
    const item = LIST_ITEM.exec(line)
    if (item && indentOf(item[1] ?? '') < indent) {
      return Math.min(indent, indentOf(item[1] ?? '') + item[0].length - (item[1]?.length ?? 0))
    }
    if (indentOf(line) < indent) return 0
  }
  return 0
}
function withoutColumns(line: string, wanted: number): string {
  const at = offsetAt(line, wanted)
  return ' '.repeat(Math.max(0, columnOf(line.slice(0, at)) - wanted)) + line.slice(at)
}
