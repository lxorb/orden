import { tags } from '@lezer/highlight'
import type { BlockContext, Element, LeafBlock, LeafBlockParser, Line, MarkdownConfig } from '@lezer/markdown'
import { cellBars } from '@orden/markdown/table-row'

const DELIMITER_LINE = /^[>\s]*\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?$/
function parseRow(cx: BlockContext, line: string, start = 0, elts?: Element[], offset = 0): number {
  const bars = new Set(cellBars(line, start))
  let count = 0
  let first = true
  let cellStart = -1
  let cellEnd = -1
  let escaped = false
  const parseCell = () => {
    elts?.push(
      cx.elt(
        'TableCell',
        offset + cellStart,
        offset + cellEnd,
        cx.parser.parseInline(line.slice(cellStart, cellEnd), offset + cellStart),
      ),
    )
  }
  for (let at = start; at < line.length; at++) {
    const next = line.charCodeAt(at)
    if (bars.has(at)) {
      if (!first || cellStart > -1) count++
      first = false
      if (elts) {
        if (cellStart > -1) parseCell()
        elts.push(cx.elt('TableDelimiter', at + offset, at + offset + 1))
      }
      cellStart = cellEnd = -1
    } else if (escaped || (next !== 32 && next !== 9)) {
      if (cellStart < 0) cellStart = at
      cellEnd = at + 1
    }
    escaped = !escaped && next === 92
  }
  if (cellStart > -1) {
    count++
    if (elts) parseCell()
  }
  return count
}
const hasBar = (text: string, start: number): boolean => text.includes('|', start) && cellBars(text, start).length > 0
class TableParser implements LeafBlockParser {
  rows: Element[] | false | null = null
  nextLine(cx: BlockContext, line: Line, leaf: LeafBlock): boolean {
    if (this.rows === null) {
      this.rows = false
      const text = line.text.slice(line.pos)
      if ((line.next === 45 || line.next === 58 || line.next === 124) && DELIMITER_LINE.test(text)) {
        const first: Element[] = []
        if (parseRow(cx, leaf.content, 0, first, leaf.start) === parseRow(cx, text)) {
          this.rows = [
            cx.elt('TableHeader', leaf.start, leaf.start + leaf.content.length, first),
            cx.elt('TableDelimiter', cx.lineStart + line.pos, cx.lineStart + line.text.length),
          ]
        }
      }
    } else if (this.rows) {
      const content: Element[] = []
      parseRow(cx, line.text, line.pos, content, cx.lineStart)
      this.rows.push(cx.elt('TableRow', cx.lineStart + line.pos, cx.lineStart + line.text.length, content))
    }
    return false
  }
  finish(cx: BlockContext, leaf: LeafBlock): boolean {
    if (!this.rows) return false
    cx.addLeafElement(leaf, cx.elt('Table', leaf.start, leaf.start + leaf.content.length, this.rows))
    return true
  }
}
export const Table: MarkdownConfig = {
  defineNodes: [
    { name: 'Table', block: true },
    { name: 'TableHeader', style: { 'TableHeader/...': tags.heading } },
    'TableRow',
    { name: 'TableCell', style: tags.content },
    { name: 'TableDelimiter', style: tags.processingInstruction },
  ],
  parseBlock: [
    {
      name: 'Table',
      leaf: (_, leaf) => (hasBar(leaf.content, 0) ? new TableParser() : null),
      endLeaf(cx, line, leaf) {
        if (leaf.parsers.some((one) => one instanceof TableParser) || !hasBar(line.text, line.basePos)) return false
        const next = cx.peekLine()
        return DELIMITER_LINE.test(next) && parseRow(cx, line.text, line.basePos) === parseRow(cx, next, line.basePos)
      },
      before: 'SetextHeading',
    },
  ],
}
