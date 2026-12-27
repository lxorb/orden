import type { Block } from './tokens'

const UNSEEN = new Set(['space', 'def', 'footnoteDef', 'abbrDef'])
export const newlines = (text: string): number => text.split('\n').length - 1
export function sourceLines(tokens: readonly Block[], read: string, first: number): Block[] {
  const out: Block[] = []
  let at = 0
  let line = first
  for (const token of tokens) {
    const from = token.raw ? read.indexOf(token.raw, at) : -1
    if (from === -1) {
      out.push(token)
      continue
    }
    line += newlines(read.slice(at, from))
    const blank = /^\n*/.exec(token.raw)?.[0].length ?? 0
    if (!UNSEEN.has(token.type)) out.push({ type: 'sourceLine', raw: '', line: line + blank })
    out.push(token)
    line += newlines(token.raw)
    at = from + token.raw.length
  }
  return out
}
