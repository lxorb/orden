import type { MarkedExtension, Token, TokensList } from 'marked'

const UNSEEN = new Set(['space', 'def', 'footnoteDef', 'abbrDef'])
export const newlines = (text: string): number => text.split('\n').length - 1
export function sourceLines(body: string, first: number): MarkedExtension {
  const read = body.replace(/\r\n|\r/g, '\n')
  return {
    extensions: [{ name: 'sourceLine', renderer: (token) => `<!--line ${(token as { line?: number }).line ?? 0}-->` }],
    hooks: {
      processAllTokens(tokens: Token[] | TokensList) {
        const out: Token[] = []
        let at = 0
        let line = first
        for (const token of tokens) {
          const from = token.raw ? read.indexOf(token.raw, at) : -1
          if (from !== -1) {
            line += newlines(read.slice(at, from))
            at = from
          }
          if (from !== -1 && !UNSEEN.has(token.type)) {
            const blank = /^\n*/.exec(token.raw)?.[0].length ?? 0
            out.push({ type: 'sourceLine', raw: '', line: line + blank })
          }
          out.push(token)
          if (from !== -1) {
            line += newlines(token.raw)
            at = from + token.raw.length
          }
        }
        return 'links' in tokens ? Object.assign(out, { links: tokens.links }) : out
      },
    },
  }
}
