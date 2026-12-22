import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import type { EditorState, Line, SelectionRange, Text } from '@codemirror/state'
import type { SyntaxNode, Tree } from '@lezer/common'
import { enclosing, enclosingNamed } from './nodes'

export const PARSE_BUDGET = 200
export const treeTo = (state: EditorState, to: number): Tree =>
  ensureSyntaxTree(state, to, PARSE_BUDGET) ?? syntaxTree(state)
const CODE = new Set(['InlineCode', 'CodeText', 'CodeMark', 'CodeInfo', 'FencedCode', 'CodeBlock'])
export const inCode = (state: EditorState, pos: number, side: -1 | 1 = 1): boolean =>
  enclosingNamed(syntaxTree(state).resolveInner(pos, side), CODE) !== null
export function insideCode(state: EditorState, pos: number, side: -1 | 1 = 1): boolean {
  const node = enclosingNamed(syntaxTree(state).resolveInner(pos, side), CODE)
  const span = node && enclosingNamed(node, 'InlineCode')
  if (!span) return node !== null
  const [open, close] = span.getChildren('CodeMark')
  return open !== undefined && close !== undefined && pos >= open.to && pos <= close.from
}
function rangeInCode(state: EditorState, range: SelectionRange): boolean {
  return insideCode(state, range.from) || insideCode(state, range.to, -1)
}
const WRITTEN_AS_IS: Record<string, string> = {
  BlockMath: 'MathMark',
  InlineMath: 'MathMark',
  FrontMatter: 'FrontMatterMark',
}
const BARE_PAIR = /^[^$]?\$\$[^$]?$/
function betweenMarks(node: SyntaxNode, mark: string, pos: number): boolean {
  const marks = node.getChildren(mark)
  const open = marks[0]
  const close = marks.length > 1 ? marks[marks.length - 1] : undefined
  return open !== undefined && pos >= open.to && (close === undefined || pos <= close.from)
}
function insideWrittenAsIs(state: EditorState, pos: number, side: -1 | 1): boolean {
  const node = enclosingNamed(syntaxTree(state).resolveInner(pos, side), new Set(Object.keys(WRITTEN_AS_IS)))
  if (node) return betweenMarks(node, WRITTEN_AS_IS[node.name] ?? '', pos)
  const line = state.doc.lineAt(pos)
  const around = state.sliceDoc(Math.max(line.from, pos - 2), Math.min(line.to, pos + 2))
  return line.text.trim() !== '$$' && state.sliceDoc(pos - 1, pos + 1) === '$$' && BARE_PAIR.test(around)
}
export function rangeWrittenAsIs(state: EditorState, range: SelectionRange): boolean {
  return rangeInCode(state, range) || insideWrittenAsIs(state, range.from, 1) || insideWrittenAsIs(state, range.to, -1)
}
const VERBATIM_BLOCKS = new Set([
  'FencedCode',
  'CodeBlock',
  'Table',
  'BlockMath',
  'FrontMatter',
  'HTMLBlock',
  'CommentBlock',
])
export function verbatimBlockAt(state: EditorState, line: { from: number; to: number }): SyntaxNode | null {
  const tree = treeTo(state, line.to)
  return (
    enclosingNamed(tree.resolveInner(line.to, -1), VERBATIM_BLOCKS) ??
    enclosingNamed(tree.resolveInner(line.from, 1), VERBATIM_BLOCKS)
  )
}
export function inVerbatimBlock(state: EditorState, line: { from: number; to: number }): boolean {
  return verbatimBlockAt(state, line) !== null
}
export interface Place {
  opens: number
  words: number
  beside: string
  under: string
}
const spaced = (lead: string): string => (lead.endsWith('>') ? `${lead} ` : lead)
export function placeOf(state: EditorState, line: Line): Place {
  const tree = treeTo(state, line.to)
  let at = line.from
  let under = ''
  let opens: number | null = null
  for (;;) {
    const space = /^[ \t]*/.exec(line.text.slice(at - line.from))?.[0] ?? ''
    at += space.length
    under += space
    const mark = tree.resolveInner(at, 1)
    const quote = mark.name === 'QuoteMark'
    if (at >= line.to || mark.from !== at || (!quote && mark.name !== 'ListMark')) break
    const begins = !quote || [...enclosing(mark)].some((node) => node.name === 'Blockquote' && node.from === at)
    if (begins) opens ??= under.length
    under += quote ? '>' : ' '.repeat(mark.to - mark.from)
    at = mark.to
  }
  opens ??= under.length
  return { opens: line.from + opens, words: at, beside: spaced(under.slice(0, opens)), under: spaced(under) }
}
export function columnOf(space: string): number {
  let column = 0
  for (const character of space) column = character === '\t' ? column + 4 - (column % 4) : column + 1
  return column
}
const QUOTE_MARK = /[ \t]*>[ \t]?/y
export function quoteEnd(text: string, marks = Infinity): number | null {
  let at = 0
  for (let left = marks; left > 0; left--) {
    QUOTE_MARK.lastIndex = at
    if (!QUOTE_MARK.test(text)) return marks === Infinity ? at : null
    at = QUOTE_MARK.lastIndex
  }
  return at
}
export const TAB_STOP = 4
export function offsetAt(text: string, column: number): number {
  let at = 0
  while (/[ \t]/.test(text.charAt(at)) && columnOf(text.slice(0, at)) < column) at++
  return at
}
export function heldTo(state: EditorState, line: Line, marks: number): number {
  const block = verbatimBlockAt(state, line)
  if (!block) return Infinity
  const first = state.doc.lineAt(block.from)
  return columnOf(first.text.slice(quoteEnd(first.text, marks) ?? 0, block.from - first.from))
}
export function movedLead(space: string, by: number, held: number, tabs = false, up = false): string {
  const lead = space.slice(0, offsetAt(space, Math.max(held, -by)))
  const column = Math.max(0, columnOf(lead) + by)
  const stop = tabs || lead.includes('\t') ? TAB_STOP : Infinity
  const stops = up && by < 0 && columnOf(lead) <= held ? Math.ceil(column / stop) : Math.floor(column / stop)
  return '\t'.repeat(stops) + ' '.repeat(Math.max(0, column - stops * TAB_STOP)) + space.slice(lead.length)
}
const AN_ITEM = /^((?:[ \t]*>)+[ \t]?|)([ \t]*)(?:\d+[.)]|[-*+]) +/u
export interface Item {
  quote: number
  indent: number
  tabs: boolean
  column: number
}
export function itemOf(text: string): Item | null {
  const found = AN_ITEM.exec(text)
  if (!found) return null
  const quote = found[1]?.length ?? 0
  const lead = found[2] ?? ''
  const indent = columnOf(lead)
  return { quote, indent, tabs: lead.includes('\t'), column: indent + found[0].length - quote - lead.length }
}
export function itemAbove(doc: Text, number: number, depth: number): Item | null {
  for (let at = number - 1; at >= 1; at--) {
    const text = doc.line(at).text
    const words = text.slice(quoteEnd(text) ?? 0)
    if (!words.trim()) continue
    const item = itemOf(text)
    if (item && item.indent <= depth) return item
    if (!item && !/^\s/u.test(words)) return null
  }
  return null
}
export const tooDeep = (above: Item | null, column: number): boolean => column >= (above?.column ?? 0) + TAB_STOP
const WORDLESS = new Set(['FencedCode', 'CodeBlock', 'BlockMath', 'FrontMatter'])
export function takesWords(state: EditorState, ...at: number[]): boolean {
  return at.every((pos) => {
    const line = state.doc.lineAt(pos)
    const block = verbatimBlockAt(state, line)
    if (!block) return true
    if (WORDLESS.has(block.name)) return false
    if (block.name !== 'Table') return block.to <= line.to || (pos > block.from && pos < block.to)
    const rows = [...block.getChildren('TableHeader'), ...block.getChildren('TableRow')]
    const row = rows.find((one) => one.from >= line.from && one.from <= line.to)
    const [open, close] = [row?.firstChild, row?.lastChild]
    if (!open || !close) return false
    return (open.name === 'TableCell' || pos > open.from) && (close.name === 'TableCell' || pos < close.to)
  })
}
export function wholeBlocks(state: EditorState, lines: readonly Line[]): Line[] {
  const numbers = new Set<number>()
  for (const line of lines) {
    const block = verbatimBlockAt(state, line)
    if (block?.name === 'FrontMatter') continue
    const last = block ? state.doc.lineAt(block.to).number : line.number
    for (let at = block ? state.doc.lineAt(block.from).number : last; at <= last; at++) numbers.add(at)
  }
  return [...numbers].sort((one, other) => one - other).map((number) => state.doc.line(number))
}
