import type { Token } from 'marked'
import { emojiTable, loadEmoji } from './engines'
import { readHighlight } from './highlights'
import { parseWikilink, shownText } from './links'
import { wordParser } from './word-grammar'

export type Links = ReadonlyMap<string, { href: string; title?: string | null }>
interface Piece {
  type: number
  from: number
  to: number
  children?: readonly Piece[]
}
const nameOf = (piece: Piece): string => wordParser.nodeSet.types[piece.type]?.name ?? ''
const AN_ESCAPE = /\\([!-/:-@[-`{-~])/g
const DEEPEST = 32
const EMAIL = /^[^\s@<>()[\]:/]+@/
const unescaped = (text: string): string => text.replace(AN_ESCAPE, '$1')
export const labelOf = (label: string): string => label.toLowerCase().replace(/\s+/g, ' ')
export const linkTarget = (url?: string | null, title?: string | null) => ({
  href: unescaped((url ?? '').replace(/^<(.*)>$/, '$1')),
  title: title ? unescaped(title.slice(1, -1)) : null,
})
const WRAPS: Record<string, 'em' | 'strong' | 'del' | 'subscript' | 'superscript' | 'highlight'> = {
  Emphasis: 'em',
  StrongEmphasis: 'strong',
  Strikethrough: 'del',
  Subscript: 'subscript',
  Superscript: 'superscript',
  Highlight: 'highlight',
}
export function wordTokens(src: string, links: Links | undefined, breaks = false): Token[] {
  let inLink = false
  let depth = 0
  const text = (raw: string, said = raw): Token => ({ type: 'text', raw, text: said })
  const slice = ({ from, to }: { from: number; to: number }) => src.slice(from, to)
  const inside = (piece: Piece, open = 1, close = -1): Token[] => {
    const parts = piece.children ?? []
    return read(parts.slice(open, close), parts[open - 1]?.to ?? piece.from, parts.at(close)?.from ?? piece.to)
  }
  function plain(out: Token[], from: number, to: number) {
    if (from >= to) return
    const lines = breaks ? src.slice(from, to).split('\n') : [src.slice(from, to)]
    for (const [at, line] of lines.entries()) {
      const last = at === lines.length - 1
      let end = line.length
      while (!last && line[end - 1] === ' ') end--
      if (end) out.push(text(line.slice(0, end)))
      if (!last) out.push({ type: 'br', raw: `${line.slice(end)}\n` })
    }
  }
  function read(pieces: readonly Piece[], from: number, to: number): Token[] {
    const out: Token[] = []
    let at = from
    for (let index = 0; index < pieces.length; index++) {
      const piece = pieces[index]
      if (!piece) break
      if (nameOf(piece) === 'Entity') continue
      plain(out, at, piece.from)
      at = piece.to
      const script = nameOf(piece) === 'HTMLTag' ? /^<(su[bp])>$/i.exec(slice(piece))?.[1]?.toLowerCase() : undefined
      let end = script ? index + 1 : pieces.length
      for (let next = pieces[end]; next && nameOf(next) !== 'HTMLTag'; next = pieces[end]) end++
      const closer = pieces[end]
      if (closer && slice(closer).toLowerCase() === `</${script}>`) {
        const said = src.slice(piece.to, closer.from)
        if (said && !said.includes('\n')) {
          const tokens = read(pieces.slice(index + 1, end), piece.to, closer.from)
          out.push({
            type: script === 'sup' ? 'superscript' : 'subscript',
            raw: src.slice(piece.from, closer.to),
            text: said,
            tokens,
          })
          at = closer.to
          index = end
          continue
        }
      }
      depth++
      out.push(...(depth > DEEPEST ? [text(slice(piece))] : drawn(piece)))
      depth--
    }
    plain(out, at, to)
    return out
  }
  function drawn(piece: Piece): Token[] {
    const raw = slice(piece)
    const name = nameOf(piece)
    const wrap = WRAPS[name]
    if (wrap === 'highlight') {
      const [open, close] = [piece.children?.[0]?.to ?? 0, piece.children?.at(-1)?.from ?? 0]
      const { colour, from } = readHighlight(src.slice(open, close))
      return [
        {
          type: wrap,
          raw,
          text: src.slice(open + from, close),
          tone: colour.tone,
          tokens: read((piece.children ?? []).slice(1, -1), open + from, close),
        },
      ]
    }
    if (wrap) return [{ type: wrap, raw, text: raw, tokens: inside(piece) }]
    switch (name) {
      case 'Escape':
        return [text(raw, raw.slice(1))]
      case 'InlineCode': {
        const [open, close] = [piece.children?.[0]?.to ?? 0, piece.children?.at(-1)?.from ?? 0]
        const said = src.slice(open, close).replace(/\n/g, ' ')
        return [{ type: 'codespan', raw, text: /^ .* $/.test(said) && said.trim() ? said.slice(1, -1) : said }]
      }
      case 'HardBreak':
        return [{ type: 'br', raw }]
      case 'HTMLTag':
      case 'Comment':
      case 'ProcessingInstruction':
        if (/^<a\s/i.test(raw)) inLink = true
        else if (/^<\/a>/i.test(raw)) inLink = false
        return [{ type: 'html', raw, text: raw }]
      case 'Autolink': {
        const url = raw.slice(1, -1)
        if (inLink) return [text(raw, url)]
        return [{ type: 'link', raw, text: url, href: EMAIL.test(url) ? `mailto:${url}` : url, tokens: [text(url)] }]
      }
      case 'URL': {
        const url = unescaped(raw)
        if (inLink) return [text(raw, url)]
        const href = EMAIL.test(url) ? `mailto:${url}` : /^www\./i.test(url) ? `http://${url}` : url
        return [{ type: 'link', raw, text: url, href, tokens: [text(raw, url)] }]
      }
      case 'InlineMath': {
        const [open, close] = piece.children ?? []
        const said = src.slice(open?.to, close?.from)
        return [{ type: 'inlineMath', raw, text: said, display: (open?.to ?? 0) - piece.from === 2 }]
      }
      case 'FootnoteRef':
        return [{ type: 'footnoteRef', raw, id: raw.slice(2, -1) }]
      case 'Hashtag':
        return inLink ? [text(raw)] : [{ type: 'hashtag', raw, text: raw, name: raw.slice(1) }]
      case 'Emoji': {
        const table = emojiTable()
        if (!table) void loadEmoji()
        const character = table?.get(raw.slice(1, -1))
        return [character ? { type: 'emoji', raw, text: character } : text(raw)]
      }
      case 'Wikilink': {
        const embed = raw.startsWith('!')
        const link = parseWikilink(raw.slice(embed ? 3 : 2, -2), embed)
        return link ? [{ type: 'wikilink', raw, text: shownText(link), link }] : [text(raw)]
      }
      case 'PercentComment':
        return []
      case 'Link':
      case 'Image':
        return linked(piece, raw, name === 'Image')
      default:
        return [text(raw)]
    }
  }
  const wordsOf = (tokens: readonly Token[]): string =>
    tokens
      .map((one) => {
        const inner: Token[] | undefined = 'tokens' in one ? one.tokens : undefined
        return inner ? wordsOf(inner) : 'text' in one ? String(one.text) : ''
      })
      .join('')
  function linked(piece: Piece, raw: string, image: boolean): Token[] {
    const parts = piece.children ?? []
    const closing = parts.findIndex((part, at) => at > 0 && nameOf(part) === 'LinkMark')
    const [open, close] = [parts[0]?.to ?? 0, parts[closing]?.from ?? 0]
    const said = src.slice(open, close)
    const rest = parts.slice(closing + 1)
    const url = rest.find((part) => nameOf(part) === 'URL')
    const title = rest.find((part) => nameOf(part) === 'LinkTitle')
    const label = rest.find((part) => nameOf(part) === 'LinkLabel')
    const before = inLink
    if (!image) inLink = true
    let found: ReturnType<Links['get']>
    if (rest.some((part) => nameOf(part) === 'LinkMark')) {
      found = linkTarget(url && slice(url), title && slice(title))
    } else {
      const named = label && label.to - label.from > 2 ? slice(label).slice(1, -1) : said
      found = image || !before ? links?.get(labelOf(named)) : undefined
    }
    if (!found) inLink = before
    const tokens = read(parts.slice(1, closing), open, close)
    inLink = before
    if (!found) {
      const after = label
        ? [text(src.slice(close, label.from + 1)), ...again(label.from + 1, label.to - 1), text(']')]
        : [text(src.slice(close, piece.to))]
      return [text(raw.slice(0, open - piece.from)), ...tokens, ...after]
    }
    const target = { raw, href: found.href, title: found.title ?? null }
    if (!image) return [{ type: 'link', ...target, text: said, tokens }]
    const alt = wordsOf(tokens)
    return [{ type: 'image', ...target, text: alt, tokens: [text(alt)] }]
  }
  const again = (from: number, to: number) => read(wordParser.parseInline(src.slice(from, to), from), from, to)
  return read(wordParser.parseInline(src, 0), 0, src.length)
}
