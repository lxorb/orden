import type { MarkedExtension, TokenizerExtension } from 'marked'
import { formulaEnd } from './fences'
import { firstStart, lineStart } from './starts'

const ON_ONE_LINE = /^\$\$(?![\s$])([^\n]*?)(?<![\s$])\$\$[ \t]*(?:\n|$)/
function formula(src: string): { type: 'blockMath'; raw: string; text: string } | null {
  const short = ON_ONE_LINE.exec(src)
  if (short) return { type: 'blockMath', raw: short[0], text: short[1] ?? '' }
  const end = /^ {0,3}\$\$[ \t]*\n/.test(src) ? formulaEnd(src) : -1
  if (end === -1) return null
  const text = src.slice(src.indexOf('\n') + 1, src.lastIndexOf('\n', end - 1))
  return { type: 'blockMath', raw: src.slice(0, end + 1), text }
}
function mathBlock(src: string, at: number): number | null {
  const line = lineStart(src, at, { blanks: 3, orString: true })
  return line !== null && formula(src.slice(line).replace(/^\n/, '')) ? line : null
}
export const blockMath: TokenizerExtension = {
  name: 'blockMath',
  level: 'block',
  start: (src: string) => firstStart(src, ['$$'], mathBlock),
  tokenizer: (src: string) => formula(src) ?? undefined,
}
const OPENS_BLOCK =
  /^(?:(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)|#{1,6}(?:[ \t]|$)|>|\||`{3,}|~{3,}|\$\$|<|\[[^\]]*\]:|(?:[-*_][ \t]*){3,}$)/
export const definitionList: TokenizerExtension = {
  name: 'definitionList',
  level: 'block',
  tokenizer(src: string) {
    const block = /^((?:[^\n:][^\n]*\n(?:[ \t]{0,3}:[ \t]+[^\n]*(?:\n|$))+)+)/.exec(src)?.[1]
    if (block === undefined) return undefined
    const items: { term: string; details: string[] }[] = []
    for (const line of block.split('\n')) {
      if (!line.trim()) continue
      const detail = /^[ \t]{0,3}:[ \t]+(.*)$/.exec(line)
      if (detail) items.at(-1)?.details.push(detail[1] ?? '')
      else items.push({ term: line.trim(), details: [] })
    }
    if (!items.length || items.some((item) => !item.details.length)) return undefined
    if (items.some((item) => OPENS_BLOCK.test(item.term))) return undefined
    return {
      type: 'definitionList',
      raw: block,
      items: items.map((item) => ({
        term: this.lexer.inlineTokens(item.term),
        details: item.details.map((detail) => this.lexer.inlineTokens(detail)),
      })),
    }
  },
}
export const noSetextHeadings: MarkedExtension = {
  tokenizer: {
    lheading: () => undefined,
  },
}
const LONE_PICTURE = /^ {0,3}<img\b(?:"[^"\n]*"|'[^'\n]*'|[^'">\n])*>[ \t]*(?:\n|$)/i
export const picturesAsWords: MarkedExtension = {
  tokenizer: {
    html: (src: string) => (LONE_PICTURE.test(src) ? undefined : false),
  },
}
