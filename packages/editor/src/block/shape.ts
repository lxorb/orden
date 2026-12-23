import { leadOf } from '@orden/markdown/lead'
import { headingMark } from '../headings'

export type BlockShape = 'heading1' | 'heading2' | 'heading3' | 'paragraph' | 'bullet' | 'numbered' | 'task' | 'quote'
export const LISTED = new Set<BlockShape>(['bullet', 'numbered', 'task'])
export interface Words {
  lead: string
  indent: string
  nested: string
  ticked: boolean
  words: string
}
export function wordsOf(text: string, listed: boolean, quoted: boolean): Words {
  const { quotes, quote, indent, item, words } = leadOf(text)
  const headed = headingMark(text.slice(indent)).length
  const unquotes = quotes > 0 && !quoted
  return {
    lead: unquotes ? '' : text.slice(0, quote),
    indent: unquotes ? text.slice(0, text.length - text.trimStart().length) : text.slice(quote, indent),
    nested: unquotes ? text.slice(quote, indent) : '',
    ticked: listed && /x/i.test(text.slice(item, words)),
    words: text.slice(headed || !listed ? indent + headed : words),
  }
}
function markFor(shape: BlockShape, nth: number): string {
  switch (shape) {
    case 'heading1':
      return '# '
    case 'heading2':
      return '## '
    case 'heading3':
      return '### '
    case 'paragraph':
      return ''
    case 'bullet':
      return '- '
    case 'numbered':
      return `${nth}. `
    case 'task':
      return '- [ ] '
    case 'quote':
      return '> '
  }
}
export function shaped({ lead, indent, nested, ticked, words }: Words, shape: BlockShape, nth: number): string {
  const mark = shape === 'task' && ticked ? '- [x] ' : markFor(shape, nth)
  return lead + indent + (LISTED.has(shape) ? nested : '') + mark + words
}
