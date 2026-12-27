import type { Block } from './tokens'

const UNSEEN = new Set(['def', 'footnoteDef', 'abbrDef'])
export const newlines = (text: string): number => text.split('\n').length - 1
export function sourceLines(tokens: readonly Block[], read: string, first: number): Block[] {
  let at = 0
  let line = first
  let marked = -1
  const mark = ({ from }: { from?: number }): Block[] => {
    if (from === undefined) return []
    line += newlines(read.slice(at, from))
    at = from
    if (line === marked) return []
    marked = line
    return [{ type: 'sourceLine', raw: '', line }]
  }
  const all = (blocks: readonly Block[]): Block[] =>
    blocks.flatMap((block) => {
      if (UNSEEN.has(block.type)) return [block]
      const above = mark(block)
      if (block.type === 'blockquote') {
        const inside = all(block.tokens)
        return [...above, { ...block, tokens: inside[0]?.type === 'sourceLine' ? inside.slice(1) : inside }]
      }
      if (block.type !== 'list') return [...above, block]
      const items = block.items.map((item) => ({ ...item, tokens: [...mark(item), ...all(item.tokens)] }))
      return [...above, { ...block, items }]
    })
  return all(tokens)
}
