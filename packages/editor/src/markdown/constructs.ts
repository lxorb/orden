import type { Input } from '@lezer/common'
import { tags } from '@lezer/highlight'
import type { BlockContext, InlineContext, Line, MarkdownConfig } from '@lezer/markdown'
import { stripLine } from '@orden/markdown/comments'
import { frontMatterBlock } from '@orden/markdown/front-matter'
import { restOf } from '@orden/markdown/grammar'
import { parseWikilink, shownSpan } from '@orden/markdown/links'
import { markTags } from '@orden/markdown/mark-tags'
import { asks, readsOnToTheEnd } from '@orden/markdown/reuse'
import { tagAt } from '@orden/markdown/tags'
import { outsideComments } from './comment-state'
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
} from '@orden/markdown/syntax'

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
  parseBlock: [
    {
      name: 'PercentCommentBlock',
      before: 'HTMLBlock',
      endLeaf: (cx: BlockContext, line: Line) => opensPercentBlock(cx, restOf(line)),
      parse(cx: BlockContext, line: Line) {
        if (!opensPercentBlock(cx, restOf(line))) return false
        const from = cx.lineStart + line.pos
        let to = cx.lineStart + line.text.length
        while (cx.nextLine()) {
          to = cx.lineStart + line.text.length
          if (line.text.slice(line.pos).includes('%%')) {
            cx.nextLine()
            break
          }
        }
        cx.addElement(cx.elt('CommentBlock', from, to))
        return true
      },
    },
  ],
}
function opensPercentBlock(cx: BlockContext, rest: string): boolean {
  if (!rest.startsWith('%%') || stripLine(rest, null).inside !== '%%') return false
  return asks(cx, cx.lineStart, outsideComments)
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
const Hashtag: MarkdownConfig = {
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
    if (code === NEWLINE) {
      closings.set(cx, { from: pos, until: i, at: -1 })
      return -1
    }
    if (code === BACKSLASH) {
      i++
      continue
    }
    if (code === DOLLAR && !isSpace(cx.char(i - 1))) {
      closings.set(cx, { from: pos, until: i, at: i })
      return i
    }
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
          if (code === NEWLINE || code === BRACKET_OPEN) return -1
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
const FrontMatter: MarkdownConfig = {
  defineNodes: [
    { name: 'FrontMatter', block: true, style: markTags.frontMatter },
    { name: 'FrontMatterMark', style: tags.processingInstruction },
  ],
  parseBlock: [
    {
      name: 'FrontMatter',
      before: 'HorizontalRule',
      parse(cx: BlockContext, line: Line) {
        if (cx.lineStart !== 0 || line.text.trim() !== '---') return false
        const { input } = cx as unknown as { input: Input }
        const block = frontMatterBlock(input.read(0, input.length))
        if (!block) {
          readsOnToTheEnd(cx)
          return false
        }
        const marks = [cx.elt('FrontMatterMark', block.from, block.from + 3)]
        let to = block.from + 3
        while (cx.nextLine()) {
          if (cx.lineStart === block.close) {
            marks.push(cx.elt('FrontMatterMark', cx.lineStart, cx.lineStart + 3))
            to = cx.lineStart + 3
            cx.nextLine()
            break
          }
          to = cx.lineStart + line.text.length
        }
        cx.addElement(cx.elt('FrontMatter', 0, to, marks))
        return true
      },
    },
  ],
}
export { Footnote, FrontMatter, Hashtag, Highlight, InlineMath, PercentComment, Wikilink }
