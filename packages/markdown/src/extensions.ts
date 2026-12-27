import { calloutChevron, calloutIcon, calloutOf, opensCallout, writtenRightToLeft } from './callouts'
import { loadMaths, MOST_EMS, mathsEngine } from './engines'
import { highlightTone } from './highlights'
import { escape, fragment } from './html'
import { rowsOf } from './links'
import type { Block, Draw, Drawers, Paragraph, Quote, Word } from './tokens'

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
const formula = (tex: string, display: boolean, own: boolean): string => {
  const tag = own ? 'div' : 'span'
  const named = display ? 'math-block' : 'math-inline'
  return `<${tag} class="${named}" data-tex="${escape(tex)}">${math(tex, display, own)}</${tag}>`
}
function afterMarker(tokens: readonly Word[], cut: number): Word[] {
  const out: Word[] = []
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
    if (token.type === 'words') out.push({ ...token, raw: kept, text: kept })
  }
  return out
}
function quote({ tokens, text }: Quote, draw: Draw): string {
  const first = tokens[0]
  const opening = first && opensCallout(first) ? (first as Paragraph) : null
  const found = opening ? calloutOf(opening.text) : null
  if (!opening || !found) return `<blockquote>\n${draw.blocks(tokens)}</blockquote>\n`
  const inside = afterMarker(opening.tokens, found.taken)
  const rest: Block[] = inside.length
    ? [{ ...opening, text: found.rest, tokens: inside }, ...tokens.slice(1)]
    : tokens.slice(1)
  const look = found.look === null ? '' : ` callout-${found.look}`
  const title = escape(found.title || found.label)
  const box = found.foldable ? 'details' : 'div'
  const head = found.foldable ? 'summary' : 'p'
  const open = found.foldable && !found.folded ? ' open' : ''
  const chevron = found.foldable ? calloutChevron() : ''
  const marker = text.indexOf(']')
  const dir = writtenRightToLeft(text.slice(marker + 1)) ? ' dir="rtl"' : ''
  return (
    `<${box} class="callout${look}" data-callout="${escape(found.type)}"${dir}${open}>` +
    `<${head} class="callout-title">` +
    `${chevron}${calloutIcon(found.look)}<span>${title}</span></${head}>\n` +
    `<div class="callout-body">\n${draw.blocks(rest)}</div></${box}>\n`
  )
}
const ABBREVIATION = /^\*\[([^\]\n]+)\]:[ \t]*(.*)(?:\n|$)/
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
export const constructs: Pick<
  Drawers,
  'blockquote' | 'blockMath' | 'inlineMath' | 'highlight' | 'definitionList' | 'footnoteDef' | 'footnoteRef'
> = {
  blockquote: quote,
  blockMath: ({ text }) => formula(text, true, true),
  inlineMath: ({ text, display }) => formula(text, display, false),
  highlight(token, draw) {
    const drawn = highlightTone(token.tone).className
    return `<mark${drawn ? ` class="${drawn}"` : ''}>${draw.words(token.tokens)}</mark>`
  },
  definitionList(token, draw) {
    const items = token.items.map(({ term, details }) => {
      const named = term.length ? `<dt>${draw.words(term)}</dt>\n` : ''
      return named + details.map((detail) => `<dd>${draw.words(detail)}</dd>`).join('\n')
    })
    return `<dl>\n${items.join('\n')}\n</dl>\n`
  },
  footnoteDef({ id, tokens }, draw) {
    const key = fragment(id)
    return `<li id="fn-${key}"><a class="footnote-back" href="#fnref-${key}">${escape(id)}</a> ${draw.words(tokens)}</li>\n`
  },
  footnoteRef({ id }) {
    const key = fragment(id)
    return `<sup class="footnote-ref" id="fnref-${key}"><a href="#fn-${key}">${escape(id)}</a></sup>`
  },
}
