import { tags } from '@lezer/highlight'
import {
  type BlockContext,
  type BlockParser,
  type Element,
  type Line,
  type MarkdownConfig,
  parser,
  Table,
  TaskList,
} from '@lezer/markdown'
import { closerAhead, depthOf, FencedCode, insideContainers } from './fenced-code'
import { MATHS_MARK, opensBlock } from './fences'
import { markTags } from './mark-tags'
import { DOLLAR } from './syntax'

const ONE_LINE = /^\$\$(?![\s$])[^\n]*?(?<![\s$])\$\$$/
export const restOf = (line: Line) => line.text.slice(line.pos).trimEnd()
const closesFormula = (line: Line): boolean => MATHS_MARK.test(line.text.slice(line.basePos))
function goesOn(cx: BlockContext, line: Line): boolean {
  if (insideContainers(cx, line)) return true
  const rest = line.text.slice(line.basePos)
  const holders = Array.from({ length: cx.depth }, (_, depth) => cx.parentType(depth).name)
  const inList = (ordered: boolean) => holders.includes(ordered ? 'OrderedList' : 'BulletList')
  if (rest.trim() === '' || opensBlock(rest, inList)) return false
  for (let depth = depthOf(line); depth < cx.depth; depth++)
    if (cx.parentType(depth).name === 'Blockquote') return false
  return true
}
function closesBelow(cx: BlockContext, line: Line): boolean {
  let lines = 0
  return closerAhead(cx, line, DOLLAR, 2, goesOn, () => (++lines > 1 && closesFormula(line) ? 2 : 0))
}
const BlockMath: MarkdownConfig = {
  defineNodes: [
    { name: 'BlockMath', block: true, style: markTags.math },
    { name: 'MathMark', style: tags.processingInstruction },
  ],
  parseBlock: [
    {
      name: 'BlockMath',
      before: 'HorizontalRule',
      endLeaf: (cx: BlockContext, line: Line) =>
        line.next === DOLLAR &&
        (ONE_LINE.test(restOf(line)) || (MATHS_MARK.test(restOf(line)) && closesBelow(cx, line))),
      parse(cx: BlockContext, line: Line) {
        const rest = restOf(line)
        if (ONE_LINE.test(rest)) {
          const at = cx.lineStart + line.pos
          const end = at + rest.length
          cx.addElement(
            cx.elt('BlockMath', at, end, [cx.elt('MathMark', at, at + 2), cx.elt('MathMark', end - 2, end)]),
          )
          cx.nextLine()
          return true
        }
        if (!MATHS_MARK.test(rest) || !closesBelow(cx, line)) return false
        const from = cx.lineStart + line.pos
        const marks = [cx.elt('MathMark', from, from + 2)]
        let to = from + 2
        for (let lines = 1; cx.nextLine() && goesOn(cx, line); lines++) {
          marks.push(...line.markers)
          if (lines > 1 && closesFormula(line)) {
            const close = cx.lineStart + line.pos
            marks.push(cx.elt('MathMark', close, close + 2))
            to = close + 2
            cx.nextLine()
            break
          }
        }
        cx.addElement(cx.elt('BlockMath', from, to, marks))
        return true
      },
    },
  ],
}
const lineBlock = (
  name: string,
  before: string,
  opens: RegExp,
  parts: (cx: BlockContext, from: number, text: string, match: RegExpExecArray) => Element[],
): BlockParser => ({
  name,
  before,
  endLeaf: (_cx, line) => opens.test(line.text.slice(line.pos)),
  parse(cx, line) {
    const text = line.text.slice(line.pos)
    const match = opens.exec(text)
    if (!match) return false
    const from = cx.lineStart + line.pos
    cx.addElement(cx.elt(name, from, from + text.length, parts(cx, from, text, match)))
    cx.nextLine()
    return true
  },
})
function labelled(cx: BlockContext, kind: string, from: number, [whole, label = '']: RegExpExecArray): Element[] {
  const closes = from + 2 + label.length
  return [
    cx.elt(`${kind}Mark`, from, from + 2),
    cx.elt(`${kind}Label`, from + 2, closes),
    cx.elt(`${kind}Mark`, closes, from + whole.length),
  ]
}
const FootnoteDef: MarkdownConfig = {
  defineNodes: [
    { name: 'FootnoteDef', block: true },
    { name: 'FootnoteMark', style: tags.processingInstruction },
    { name: 'FootnoteLabel', style: tags.labelName },
  ],
  parseBlock: [
    lineBlock('FootnoteDef', 'LinkReference', /^\[\^([^\]\s]+)\]:/, (cx, from, text, match) => [
      ...labelled(cx, 'Footnote', from, match),
      ...cx.parser.parseInline(text.slice(match[0].length), from + match[0].length),
    ]),
  ],
}
const DefinitionList: MarkdownConfig = {
  defineNodes: [
    { name: 'DefinitionDetail', block: true },
    { name: 'DefinitionMark', style: tags.processingInstruction },
  ],
  parseBlock: [
    lineBlock('DefinitionDetail', 'SetextHeading', /^:[ \t]+\S/, (cx, from, text) => [
      cx.elt('DefinitionMark', from, from + 1),
      ...cx.parser.parseInline(text.slice(1), from + 1),
    ]),
  ],
}
const Abbreviation: MarkdownConfig = {
  defineNodes: [
    { name: 'AbbrevDef', block: true },
    { name: 'AbbrevMark', style: tags.processingInstruction },
    { name: 'AbbrevLabel', style: tags.labelName },
  ],
  parseBlock: [
    lineBlock('AbbrevDef', 'LinkReference', /^\*\[([^\]\n]+)\]:/, (cx, from, _text, match) =>
      labelled(cx, 'Abbrev', from, match),
    ),
  ],
}
export const NoSetextHeadings: MarkdownConfig = { remove: ['SetextHeading'] }
export const blockConstructs = [BlockMath, FootnoteDef, DefinitionList, Abbreviation, FencedCode, NoSetextHeadings]
const NO_WORDS = 'Escape Entity InlineCode HTMLTag Emphasis HardBreak Link Image LinkEnd'.split(' ')
export const blockParser = parser.configure([Table, TaskList, ...blockConstructs, { remove: NO_WORDS }])
