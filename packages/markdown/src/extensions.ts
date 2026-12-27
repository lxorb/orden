import type { MarkedExtension, Parser, Token, Tokens } from 'marked'
import { calloutChevron, calloutIcon, calloutOf, opensCallout, writtenRightToLeft } from './callouts'
import { loadMaths, MOST_EMS, mathsEngine } from './engines'
import { highlightTone } from './highlights'
import { escape, fragment } from './html'
import { rowsOf } from './links'

const ESCAPED_IN_ERROR: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
const TEX_LABEL = /\\label\s*\{[^}]*\}/g
const MATHS_KEPT = 4000
const drawnMaths = new Map<string, string>()
function math(written: string, display: boolean, own = display): string {
  const tex = written.replace(TEX_LABEL, '')
  const engine = mathsEngine()
  const escaped = () => tex.replace(/[&<>]/g, (c) => ESCAPED_IN_ERROR[c] ?? c)
  if (!engine) {
    void loadMaths()
    return own ? `<pre>${escaped()}</pre>` : `<code>${escaped()}</code>`
  }
  const key = `${display ? 'd' : 'i'}${tex}`
  const held = drawnMaths.get(key)
  if (held !== undefined) {
    drawnMaths.delete(key)
    drawnMaths.set(key, held)
    return held
  }
  try {
    const drawn = engine.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      output: 'html',
      maxSize: MOST_EMS,
    })
    drawnMaths.set(key, drawn)
    if (drawnMaths.size > MATHS_KEPT) drawnMaths.delete(drawnMaths.keys().next().value ?? '')
    return drawn
  } catch {
    return own ? `<pre class="math-error">${escaped()}</pre>` : `<code>${escaped()}</code>`
  }
}
const wrapped = (type: string, tag: string) => ({
  name: type,
  renderer(this: { parser: Parser }, token: Tokens.Generic) {
    return `<${tag}>${this.parser.parseInline(token.tokens ?? [])}</${tag}>`
  },
})
export const highlight: MarkedExtension = {
  extensions: [
    {
      name: 'highlight',
      renderer(token: Tokens.Generic) {
        const drawn = highlightTone(typeof token.tone === 'number' ? token.tone : null).className
        const tone = drawn ? ` class="${drawn}"` : ''
        return `<mark${tone}>${this.parser.parseInline(token.tokens ?? [])}</mark>`
      },
    },
    wrapped('subscript', 'sub'),
    wrapped('superscript', 'sup'),
  ],
}
function drawing(token: Tokens.Generic, own: boolean): string {
  const tex = String(token.text ?? '')
  const display = own || token.display === true
  const tag = own ? 'div' : 'span'
  const named = display ? 'math-block' : 'math-inline'
  return `<${tag} class="${named}" data-tex="${escape(tex)}">${math(tex, display, own)}</${tag}>`
}
export const maths: MarkedExtension = {
  extensions: [
    { name: 'blockMath', renderer: (token: Tokens.Generic) => drawing(token, true) },
    { name: 'inlineMath', renderer: (token: Tokens.Generic) => drawing(token, false) },
  ],
}
function afterMarker(tokens: Token[], cut: number): Token[] {
  const out: Token[] = []
  let left = cut
  for (const token of tokens) {
    if (left <= 0) {
      out.push(token)
      continue
    }
    const raw = token.raw
    if (raw.length <= left) {
      left -= raw.length
      continue
    }
    const kept = raw.slice(left)
    left = 0
    if (token.type === 'text') out.push({ ...token, raw: kept, text: kept })
  }
  return out
}
export const callouts: MarkedExtension = {
  renderer: {
    blockquote(token: Tokens.Blockquote) {
      const first = token.tokens[0]
      const opening = first && opensCallout(first) ? (first as Tokens.Paragraph) : null
      const found = opening ? calloutOf(opening.text) : null
      if (!opening || !found) {
        return `<blockquote>\n${this.parser.parse(token.tokens)}</blockquote>\n`
      }
      const inside = afterMarker(opening.tokens, found.taken)
      const rest: Token[] = inside.length
        ? [{ ...opening, text: found.rest, tokens: inside }, ...token.tokens.slice(1)]
        : token.tokens.slice(1)
      const look = found.look === null ? '' : ` callout-${found.look}`
      const title = escape(found.title || found.label)
      const box = found.foldable ? 'details' : 'div'
      const head = found.foldable ? 'summary' : 'p'
      const open = found.foldable && !found.folded ? ' open' : ''
      const chevron = found.foldable ? calloutChevron() : ''
      const marker = token.text.indexOf(']')
      const dir = writtenRightToLeft(token.text.slice(marker + 1)) ? ' dir="rtl"' : ''
      return (
        `<${box} class="callout${look}" data-callout="${escape(found.type)}"${dir}${open}>` +
        `<${head} class="callout-title">` +
        `${chevron}${calloutIcon(found.look)}<span>${title}</span></${head}>\n` +
        `<div class="callout-body">\n${this.parser.parse(rest)}</div></${box}>\n`
      )
    },
  },
}
export const emoji: MarkedExtension = {
  extensions: [{ name: 'emoji', renderer: (token: Tokens.Generic) => String(token.text) }],
}
export const definitionLists: MarkedExtension = {
  extensions: [
    {
      name: 'definitionList',
      renderer(token: Tokens.Generic) {
        const items = token.items as { term: Tokens.Generic[]; details: Tokens.Generic[][] }[]
        const body = items
          .map((item) => {
            const term = item.term.length ? `<dt>${this.parser.parseInline(item.term)}</dt>\n` : ''
            const details = item.details.map((detail) => `<dd>${this.parser.parseInline(detail)}</dd>`).join('\n')
            return `${term}${details}`
          })
          .join('\n')
        return `<dl>\n${body}\n</dl>\n`
      },
    },
  ],
}
const ABBREVIATION = /^\*\[([^\]\n]+)\]:[ \t]*(.*)(?:\n|$)/
export const abbreviations: MarkedExtension = {
  extensions: [
    {
      name: 'abbrDef',
      renderer: () => '',
    },
  ],
}
export function collectAbbreviations(source: string): Map<string, string> {
  const found = new Map<string, string>()
  if (!source.includes('*[')) return found
  for (const { text, code } of rowsOf(source)) {
    const match = code ? null : ABBREVIATION.exec(text)
    if (!match) continue
    const term = match[1]?.trim()
    if (term) found.set(term, (match[2] ?? '').trim())
  }
  return found
}
export const footnotes: MarkedExtension = {
  extensions: [
    {
      name: 'footnoteDef',
      renderer(token: Tokens.Generic) {
        const id = String(token.id)
        const key = fragment(id)
        const body = this.parser.parseInline(token.tokens ?? [])
        return `<li id="fn-${key}"><a class="footnote-back" href="#fnref-${key}">${escape(id)}</a> ${body}</li>\n`
      },
    },
    {
      name: 'footnoteRef',
      renderer: (token: Tokens.Generic) => {
        const id = String(token.id)
        const key = fragment(id)
        return `<sup class="footnote-ref" id="fnref-${key}"><a href="#fn-${key}">${escape(id)}</a></sup>`
      },
    },
  ],
}
