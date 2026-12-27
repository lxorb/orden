import { frontMatterBlock } from '@orden/markdown/front-matter'
import { type Row, rowsOf } from '@orden/markdown/links'

type BlockKind = 'front-matter' | 'heading' | 'paragraph' | 'item' | 'fence' | 'row' | 'quote'
export interface Block {
  from: number
  to: number
  kind: BlockKind
}
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/
const ROW = /^\s*\|/
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s/
const QUOTE = /^\s{0,3}>/
const LEAD: Partial<Record<BlockKind, RegExp>> = {
  item: /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/,
  heading: /^ {0,3}#{1,6}\s*/,
  quote: /^\s{0,3}>\s?/,
  row: /^\s*\|\s*/,
}
const ROW_END = /\s*\|?\s*$/
export function contentOf(text: string, block: Block): Block {
  const written = text.slice(block.from, block.to)
  const lead = LEAD[block.kind]?.exec(written)?.[0].length ?? 0
  const trail = block.kind === 'row' ? (ROW_END.exec(written.slice(lead))?.[0].length ?? 0) : 0
  const from = block.from + lead
  return { ...block, from, to: Math.max(from, block.to - trail) }
}
export function blocksOf(text: string): Block[] {
  const out: Block[] = []
  const front = frontMatterBlock(text)
  if (front)
    out.push({
      from: 0,
      to: text[front.to - 1] === '\n' ? front.to - 1 : front.to,
      kind: 'front-matter',
    })
  let open: Block | null = null
  let fence: Row['code'] = null
  const close = () => {
    if (open) out.push(open)
    open = null
  }
  for (const { text: line, from, matter, code } of rowsOf(text)) {
    if (matter) continue
    const to = from + line.length
    if (open && fence && code === fence) {
      open.to = to
      continue
    }
    if (fence || code?.fenced) close()
    fence = code?.fenced ? code : null
    if (fence) {
      open = { from, to, kind: 'fence' }
      continue
    }
    if (!line.trim()) {
      close()
      continue
    }
    const own: BlockKind | null = HEADING.test(line)
      ? 'heading'
      : ROW.test(line)
        ? 'row'
        : ITEM.test(line)
          ? 'item'
          : null
    if (own === 'heading' || own === 'row') {
      close()
      out.push({ from, to, kind: own })
      continue
    }
    if (own === 'item') {
      close()
      open = { from, to, kind: 'item' }
      continue
    }
    const kind: BlockKind = QUOTE.test(line) ? 'quote' : 'paragraph'
    if (open && (open.kind === kind || open.kind === 'item' || kind === 'paragraph')) {
      open.to = to
      continue
    }
    close()
    open = { from, to, kind }
  }
  close()
  return out
}
