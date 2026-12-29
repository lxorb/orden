import { tags } from '@lezer/highlight'
import {
  Autolink,
  Emoji,
  type InlineContext,
  type MarkdownConfig,
  parser,
  Strikethrough,
  Subscript,
  Superscript,
} from '@lezer/markdown'
import { parseWikilink, shownSpan } from './links'
import { markTags } from './mark-tags'
import {
  BACKSLASH,
  BANG,
  BRACKET_CLOSE,
  BRACKET_OPEN,
  CARET,
  DOLLAR,
  EQUALS,
  HASH,
  isDigit,
  isSpace,
  NEWLINE,
  PERCENT,
} from './syntax'
import { tagAt } from './tags'

const COMMENT_DELIMITER = { resolve: 'PercentComment', mark: 'PercentCommentMark' }
const PercentComment: MarkdownConfig = {
  defineNodes: [
    { name: 'PercentComment', style: tags.comment },
    { name: 'PercentCommentMark', style: tags.processingInstruction },
  ],
  parseInline: [
    {
      name: 'PercentComment',
      triggers: '%',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== PERCENT || cx.char(pos + 1) !== PERCENT) return -1
        return cx.addDelimiter(COMMENT_DELIMITER, pos, pos + 2, true, true)
      },
    },
  ],
}
const HIGHLIGHT_DELIMITER = { resolve: 'Highlight', mark: 'HighlightMark' }
const Highlight: MarkdownConfig = {
  defineNodes: [
    { name: 'Highlight', style: markTags.highlight },
    { name: 'HighlightMark', style: tags.processingInstruction },
  ],
  parseInline: [
    {
      name: 'Highlight',
      triggers: '=',
      after: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== EQUALS || cx.char(pos + 1) !== EQUALS) return -1
        const before = cx.slice(pos - 1, pos)
        const after = cx.slice(pos + 2, pos + 3)
        const opens = /\S/u.test(after) && after !== '='
        const closes = /\S/u.test(before) && before !== '='
        return cx.addDelimiter(HIGHLIGHT_DELIMITER, pos, pos + 2, opens, closes)
      },
    },
  ],
}
const Wikilink: MarkdownConfig = {
  defineNodes: [{ name: 'Wikilink' }, { name: 'WikilinkMark', style: tags.processingInstruction }],
  parseInline: [
    {
      name: 'Wikilink',
      triggers: '![',
      before: 'Link',
      parse(cx, next, pos) {
        const embed = next === BANG
        if (!embed && next !== BRACKET_OPEN) return -1
        const open = embed ? pos + 1 : pos
        if (cx.char(open) !== BRACKET_OPEN || cx.char(open + 1) !== BRACKET_OPEN) return -1
        for (let i = open + 2; i < cx.end; i++) {
          const code = cx.char(i)
          if (code === NEWLINE || code === BRACKET_OPEN) return -1
          if (code !== BRACKET_CLOSE) continue
          if (cx.char(i + 1) !== BRACKET_CLOSE) return -1
          const from = open + 2
          const inner = cx.slice(from, i)
          if (!parseWikilink(inner, embed)) return -1
          const shown = shownSpan(inner)
          const to = i + 2
          return cx.addElement(
            cx.elt('Wikilink', pos, to, [
              cx.elt('WikilinkMark', pos, from + shown.from),
              cx.elt('WikilinkMark', from + shown.to, to),
            ]),
          )
        }
        return -1
      },
    },
  ],
}
export const Hashtag: MarkdownConfig = {
  defineNodes: [{ name: 'Hashtag', style: markTags.hashtag }],
  parseInline: [
    {
      name: 'Hashtag',
      triggers: '#',
      parse(cx, next, pos) {
        if (next !== HASH) return -1
        const name = tagAt(cx.text, pos - cx.offset)
        if (name === null) return -1
        return cx.addElement(cx.elt('Hashtag', pos, pos + 1 + name.length))
      },
    },
  ],
}
interface Closing {
  from: number
  until: number
  at: number
}
const closings = new WeakMap<object, Closing>()
function closingDollar(cx: InlineContext, pos: number): number {
  const known = closings.get(cx)
  if (known && pos >= known.from && pos < known.until) return known.at
  for (let i = pos + 1; i < cx.end; i++) {
    const code = cx.char(i)
    const splits = code === BACKSLASH && cx.char(++i) === NEWLINE
    if (code !== DOLLAR && !splits) continue
    const at = splits || isSpace(cx.char(i - 1)) ? -1 : i
    closings.set(cx, { from: pos, until: i, at })
    return at
  }
  closings.set(cx, { from: pos, until: cx.end, at: -1 })
  return -1
}
function closingPair(cx: InlineContext, pos: number): number {
  const first = cx.char(pos + 2)
  if (first === DOLLAR || isSpace(first)) return -1
  for (let i = pos + 2; i < cx.end - 1; i++) {
    const code = cx.char(i)
    if (code === NEWLINE || (code === BACKSLASH && cx.char(++i) === NEWLINE)) return -1
    if (code === DOLLAR && cx.char(i + 1) === DOLLAR) return isSpace(cx.char(i - 1)) ? -1 : i
  }
  return -1
}
const InlineMath: MarkdownConfig = {
  defineNodes: [
    { name: 'InlineMath', style: markTags.math },
    { name: 'MathMark', style: tags.processingInstruction },
  ],
  parseInline: [
    {
      name: 'InlineMath',
      triggers: '$',
      before: 'Escape',
      parse(cx, next, pos) {
        if (next !== DOLLAR) return -1
        if (cx.char(pos + 1) === DOLLAR) {
          const pair = closingPair(cx, pos)
          if (pair < 0) return -1
          return cx.addElement(
            cx.elt('InlineMath', pos, pair + 2, [cx.elt('MathMark', pos, pos + 2), cx.elt('MathMark', pair, pair + 2)]),
          )
        }
        if (isSpace(cx.char(pos + 1))) return -1
        const close = closingDollar(cx, pos)
        if (close < 0 || isDigit(cx.char(close + 1))) return -1
        return cx.addElement(
          cx.elt('InlineMath', pos, close + 1, [
            cx.elt('MathMark', pos, pos + 1),
            cx.elt('MathMark', close, close + 1),
          ]),
        )
      },
    },
  ],
}
const Footnote: MarkdownConfig = {
  defineNodes: [
    { name: 'FootnoteRef', style: markTags.footnote },
    { name: 'FootnoteMark', style: tags.processingInstruction },
    { name: 'FootnoteLabel', style: tags.labelName },
  ],
  parseInline: [
    {
      name: 'FootnoteBang',
      triggers: '!',
      before: 'Image',
      parse(cx, next, pos) {
        if (next !== BANG || cx.char(pos + 1) !== BRACKET_OPEN || cx.char(pos + 2) !== CARET) {
          return -1
        }
        return pos + 1
      },
    },
    {
      name: 'FootnoteRef',
      triggers: '[',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== BRACKET_OPEN || cx.char(pos + 1) !== CARET) return -1
        for (let i = pos + 2; i < cx.end; i++) {
          const code = cx.char(i)
          if (isSpace(code) || code === BRACKET_OPEN) return -1
          if (code === BRACKET_CLOSE) {
            if (i === pos + 2) return -1
            return cx.addElement(
              cx.elt('FootnoteRef', pos, i + 1, [
                cx.elt('FootnoteMark', pos, pos + 2),
                cx.elt('FootnoteLabel', pos + 2, i),
                cx.elt('FootnoteMark', i, i + 1),
              ]),
            )
          }
        }
        return -1
      },
    },
  ],
}
export const wordConstructs = [Wikilink, PercentComment, Highlight, InlineMath, Footnote, Hashtag]
export const wordParser = parser.configure([Strikethrough, Autolink, Subscript, Superscript, Emoji, ...wordConstructs])
export const DEEPEST = 32
export interface Piece {
  type: number
  from: number
  to: number
  children?: readonly Piece[]
}
export const nameOf = (piece: Piece): string => wordParser.nodeSet.types[piece.type]?.name ?? ''
export function codeSaid(inside: string): string {
  const said = inside.replace(/\n/g, ' ')
  return /^ .* $/.test(said) && said.trim() ? said.slice(1, -1) : said
}
