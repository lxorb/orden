import { stripLine } from './comments'
import type { Word } from './tokens'

export interface CellWords {
  text: string
  starts: (at: number) => number
  ends: (at: number) => number
}
interface Cut {
  at: number
  length: number
}
export function cellWords(source: string): CellWords {
  const comments: Cut[] = []
  const stripped = stripLine(source, null, false, (at, length) => comments.push({ at, length }))
  if (stripped.inside !== null) comments.length = 0
  const shown = stripped.inside === null ? stripped.text : source
  const lead = shown.length - shown.trimStart().length
  const pipes: Cut[] = lead ? [{ at: 0, length: lead }] : []
  const text = shown.trim().replace(/\\\|/g, (_, at: number) => {
    pipes.push({ at: at - pipes.length + (lead ? 1 : 0), length: 1 })
    return '|'
  })
  const through = (cuts: Cut[], at: number, after: boolean) =>
    cuts.reduce((sum, one) => (one.at < at || (after && one.at === at) ? sum + one.length : sum), at)
  const back = (after: boolean) => (at: number) => through(comments, through(pipes, at, after), after)
  return { text, starts: back(true), ends: back(false) }
}
const AS_WORDS = /<(?:noembed|noframes|noscript|plaintext|style|textarea|title|xmp)\b/i
export function placed(tokens: Word[], words: CellWords): Word[] {
  return AS_WORDS.test(words.text) ? tokens : placedIn(tokens, words.text, 0, words)
}
function placedIn(tokens: Word[], raw: string, from: number, words: CellWords): Word[] {
  let at = 0
  return tokens.flatMap((token) => {
    const found = Math.max(raw.indexOf(token.raw, at), at)
    const start = from + found
    at = found + token.raw.length
    const inner = 'tokens' in token && token.type !== 'image' ? token.tokens : undefined
    const held = inner ? ({ ...token, tokens: placedIn(inner, token.raw, start, words) } as Word) : token
    return [{ type: 'place', raw: '', from: words.starts(start), to: words.ends(from + at) }, held]
  })
}
