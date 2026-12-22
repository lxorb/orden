import { copyLineDown, copyLineUp, indentLess, indentMore, moveLineDown, moveLineUp } from '@codemirror/commands'
import { foldEffect, foldedRanges, indentUnit } from '@codemirror/language'
import {
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type Line,
  type StateCommand,
  type Text,
  type Transaction,
} from '@codemirror/state'
import type { SyntaxNode } from '@lezer/common'
import { ownLine } from '@orden/markdown/links'
import { isWritten, ownIdEnd } from './block/span'
import {
  columnOf,
  heldTo,
  inCode,
  type Item,
  itemAbove,
  itemOf,
  movedLead,
  placeOf,
  quoteEnd,
  TAB_STOP,
  tooDeep,
  verbatimBlockAt,
} from './code'
import { ENDS_AT_A_BLANK, type Lines, linesOf, selectedLines } from './commands'
import { rowsOf } from './lines'

function marksOf(item: Item, line: Line): number {
  return line.text.slice(0, item.quote).split('>').length - 1
}
const itemLines = (state: EditorState): boolean =>
  selectedLines(state).some((line) => itemOf(line.text) !== null && !inCode(state, line.from))
function hanging(state: EditorState, line: Line, item: Item): Line[] {
  const held: Line[] = []
  let blanks: Line[] = []
  const marks = marksOf(item, line)
  for (let at = line.number + 1; at <= state.doc.lines; at++) {
    const below = state.doc.line(at)
    const quote = quoteEnd(below.text, marks)
    if (quote === null) break
    const words = below.text.slice(quote)
    if (!words.trim()) {
      blanks.push(below)
      continue
    }
    if (columnOf(words.slice(0, words.length - words.trimStart().length)) <= item.indent) break
    held.push(...blanks, below)
    blanks = []
  }
  return held
}
function shifted(line: Line, by: number, held: number, marks = Infinity, tabs = false): ChangeSpec[] {
  const quote = quoteEnd(line.text, marks) ?? 0
  const words = line.text.slice(quote)
  if (!words.trim() || by === 0) return []
  const blanks = words.length - words.trimStart().length
  const lead = words.slice(0, blanks)
  if (tabs || lead.includes('\t')) {
    return [{ from: line.from + quote, to: line.from + quote + blanks, insert: movedLead(lead, by, held, tabs) }]
  }
  if (by > 0) return [{ from: line.from + quote, insert: ' '.repeat(by) }]
  return [{ from: line.from + quote, to: line.from + quote + Math.min(-by, blanks) }]
}
function tabbed(landing: number, item: Item, up: boolean): number {
  if (!item.tabs) return landing
  return (up ? Math.ceil(landing / TAB_STOP) : Math.floor(landing / TAB_STOP)) * TAB_STOP
}
function placeLines(
  state: EditorState,
  to: (line: Line, item: Item) => number,
  other: (line: Line, step: number) => ChangeSpec[],
): ChangeSpec[] {
  const changes: ChangeSpec[] = []
  const done = new Set<number>()
  let step = state.facet(indentUnit).length
  for (const line of selectedLines(state)) {
    if (done.has(line.number)) continue
    const item = inCode(state, line.from) ? null : itemOf(line.text)
    if (!item) {
      changes.push(...other(line, step))
      continue
    }
    const landing = to(line, item)
    step = Math.abs(landing - item.indent)
    changes.push(...shifted(line, landing - item.indent, Infinity, Infinity, item.tabs))
    const marks = marksOf(item, line)
    for (const held of hanging(state, line, item)) {
      done.add(held.number)
      changes.push(...shifted(held, landing - item.indent, heldTo(state, held, marks), marks, item.tabs))
    }
  }
  return changes
}
function partly(state: EditorState, number: number, picked: readonly number[]): Cut | null {
  const cut = cutBlockAt(state, { first: number, last: number })
  if (!cut) return null
  const [first, last] = [cut.block.from, cut.block.to].map((at) => state.doc.lineAt(at).number)
  return picked.includes(first ?? 0) && picked.includes(last ?? 0) ? null : cut
}
function inRow(state: EditorState, line: Line, { block, inRows }: Cut, by: number): ChangeSpec[] {
  if (!inRows || block.name === 'Table') return []
  const { under } = placeOf(state, state.doc.lineAt(block.from))
  const marks = under.split('>').length - 1
  const spaceOf = (text: string) => /^[ \t]*/.exec(text.slice(quoteEnd(text, marks) ?? 0))?.[0] ?? ''
  const least = block.name === 'CodeBlock' ? 0 : columnOf(spaceOf(under))
  return shifted(line, Math.max(by, Math.min(0, least - columnOf(spaceOf(line.text)))), Infinity, marks)
}
function placing(
  library: StateCommand,
  to: (state: EditorState, line: Line, item: Item, unit: number) => number,
  way: -1 | 1,
  userEvent: string,
): StateCommand {
  return (target) => {
    const { state, dispatch } = target
    const numbers = selectedLines(state).map((line) => line.number)
    if (!itemLines(state) && !numbers.some((number) => partly(state, number, numbers))) return library(target)
    if (state.readOnly) return false
    const unit = state.facet(indentUnit).length
    const other = (line: Line, step: number) => {
      const cut = partly(state, line.number, numbers)
      return cut ? inRow(state, line, cut, way * step) : shifted(line, way * step, heldTo(state, line, Infinity))
    }
    const set = state.changes(placeLines(state, (line, item) => to(state, line, item, unit), other))
    dispatch(state.update({ changes: set, selection: state.selection.map(set, 1), userEvent }))
    return true
  }
}
export const indentItems: StateCommand = placing(
  indentMore,
  (state, line, item, unit) => {
    const above = itemAbove(state.doc, line.number, item.indent)
    const step = item.tabs ? TAB_STOP : unit
    const landing = tabbed(above?.indent === item.indent ? above.column : item.indent + step, item, true)
    return tooDeep(above, landing) ? item.indent : landing
  },
  1,
  'input.indent',
)
export const outdentItems: StateCommand = placing(
  indentLess,
  (state, line, item, unit) => {
    const above = item.indent > 0 ? itemAbove(state.doc, line.number, item.indent - 1) : null
    const step = item.tabs ? TAB_STOP : unit
    return above ? above.indent : tabbed(Math.max(0, item.indent - step), item, false)
  },
  -1,
  'delete.dedent',
)
interface Beside extends Span {
  name: string
}
function blockBeside(state: EditorState, line: Line, delta: -1 | 1, anyLine: boolean): Beside | null {
  const doc = state.doc
  const inDoc = (number: number) => number >= 1 && number <= doc.lines
  let near = line.number + delta
  if (inDoc(near) && !isWritten(state, near)) near += delta
  if (delta < 0 && inDoc(near) && ownLine(doc.line(near).text)) {
    near += delta
    if (inDoc(near) && !isWritten(state, near)) near += delta
  }
  if (!inDoc(near)) return null
  const found = doc.line(near)
  const block = verbatimBlockAt(state, found)
  if (!block) return anyLine && found.text.trim() ? { name: '', from: found.from, to: found.to } : null
  return { name: block.name, from: doc.lineAt(block.from).from, to: ownIdEnd(doc, doc.lineAt(block.to).to) }
}
interface Cut {
  block: SyntaxNode
  rows: Lines | null
  inRows: boolean
}
function cutBlockAt(state: EditorState, lines: Lines): Cut | null {
  for (const number of [lines.first, lines.last]) {
    const block = verbatimBlockAt(state, state.doc.line(number))
    if (!block) continue
    if (block.from >= state.doc.line(lines.first).from && block.to <= state.doc.line(lines.last).to) continue
    const rows = rowsOf(state, block)
    return { block, rows, inRows: !!rows && rows.first <= lines.first && lines.last <= rows.last }
  }
  return null
}
const cutsABlock = (state: EditorState): boolean =>
  state.selection.ranges.some((range) => cutBlockAt(state, linesOf(state, range.from, range.to))?.inRows === false)
export const copyLineOver =
  (delta: -1 | 1): StateCommand =>
  (target) =>
    cutsABlock(target.state) || (delta < 0 ? copyLineUp : copyLineDown)(target)
interface Span {
  from: number
  to: number
}
function foldsBetween(state: EditorState, from: number, to: number): Span[] {
  const found: Span[] = []
  foldedRanges(state).between(from, to, (start, end) => {
    if (start >= from && end <= to) found.push({ from: start, to: end })
  })
  return found
}
function withHidden(state: EditorState, line: Line): Line {
  let last = line
  for (const fold of foldsBetween(state, last.from, state.doc.length)) {
    if (fold.from <= last.to) last = state.doc.lineAt(fold.to)
  }
  return last
}
function heldAbove(state: EditorState, line: Line): Line {
  let first = line
  foldedRanges(state).between(line.from, line.from, (start, end) => {
    if (start < line.from && end >= line.from) first = state.doc.lineAt(start)
  })
  return first
}
function movedWithFolds(
  target: { state: EditorState; dispatch: (transaction: Transaction) => void },
  first: Line,
  bottom: Line,
  delta: -1 | 1,
): boolean {
  const { state } = target
  const { doc } = state
  const last = withHidden(state, bottom)
  const near = delta < 0 ? first.number - 1 : last.number + 1
  if (near < 1 || near > doc.lines) return last.number !== bottom.number
  const nearLine = doc.line(near)
  const other =
    delta < 0
      ? { from: heldAbove(state, nearLine).from, to: nearLine.to }
      : { from: nearLine.from, to: withHidden(state, nearLine).to }
  const moving = { from: first.from, to: last.to }
  if (!foldsBetween(state, Math.min(moving.from, other.from), Math.max(moving.to, other.to)).length) {
    return false
  }
  const [top, under] = delta < 0 ? [other, moving] : [moving, other]
  const upper = doc.sliceString(top.from, top.to)
  const lower = doc.sliceString(under.from, under.to)
  const rises = under.from - top.from
  const sinks = lower.length + 1
  const shifted = (span: Span, by: number) => foldEffect.of({ from: span.from + by, to: span.to + by })
  const range = state.selection.main
  const shift = delta < 0 ? -rises : sinks
  target.dispatch(
    state.update({
      changes: { from: top.from, to: under.to, insert: `${lower}\n${upper}` },
      selection: EditorSelection.range(range.anchor + shift, range.head + shift),
      effects: [
        ...foldsBetween(state, top.from, top.to).map((span) => shifted(span, sinks)),
        ...foldsBetween(state, under.from, under.to).map((span) => shifted(span, -rises)),
      ],
      scrollIntoView: true,
      userEvent: 'move.line',
    }),
  )
  return true
}
const FIXED = new Set(['Table', 'FrontMatter'])
function landingIn(doc: Text, line: Line, indent: number): number {
  const above = itemAbove(doc, line.number, indent)
  const between = above && indent > above.indent && indent < above.column
  return between || tooDeep(above, indent) ? (above?.column ?? 0) : indent
}
function settling(target: Parameters<StateCommand>[0], passed?: Beside): Parameters<StateCommand>[0] {
  const [top] = selectedLines(target.state)
  const code = top && verbatimBlockAt(target.state, top)?.name === 'CodeBlock'
  return {
    state: target.state,
    dispatch: (made) => {
      let { state, changes } = made
      const { doc } = state
      const numbersIn = (from: number, to: number) => {
        const first = doc.lineAt(from).number
        return Array.from({ length: doc.lineAt(to).number - first + 1 }, (_, at) => first + at)
      }
      const moved = selectedLines(state).map((line) => line.number)
      const over = passed ? numbersIn(changes.mapPos(passed.from, 1), changes.mapPos(passed.to, -1)) : []
      const groups = [...(code ? [] : [moved]), ...(passed?.name === 'CodeBlock' ? [] : [over])]
      changes.iterChangedRanges((_from, _to, from, to) => {
        for (const at of numbersIn(from, to)) if (!moved.includes(at) && !over.includes(at)) groups.push([at])
      })
      for (const numbers of groups.sort(([one = 0], [other = 0]) => one - other)) {
        if (!numbers[0]) continue
        const line = state.doc.line(numbers[0])
        const item = itemOf(line.text)
        const quote = line.text.slice(0, quoteEnd(line.text) ?? 0)
        const words = line.text.slice(quote.length)
        const indent = columnOf(words.slice(0, words.length - words.trimStart().length))
        const by = landingIn(state.doc, line, indent) - indent
        const marks = quote.split('>').length - 1
        const now = state
        const lines = numbers.map((at) => now.doc.line(at))
        const settled = now.changes(
          lines.flatMap((one) => shifted(one, by, heldTo(now, one, marks), marks, item?.tabs)),
        )
        if (settled.empty) continue
        changes = changes.compose(settled)
        state = state.update({ changes: settled, filter: false }).state
      }
      const { selection } = state
      target.dispatch(target.state.update({ changes, selection, scrollIntoView: true, userEvent: 'move.line' }))
    },
  }
}
export function moveLineOver(delta: -1 | 1): StateCommand {
  return (target) => {
    const { state } = target
    const { doc } = state
    const library = delta < 0 ? moveLineUp : moveLineDown
    const range = state.selection.main
    if (cutsABlock(state)) return true
    if (state.selection.ranges.length > 1) return library(target)
    const lines = linesOf(state, range.from, range.to)
    const first = doc.line(lines.first)
    const last = doc.line(lines.last)
    const inside = cutBlockAt(state, lines)
    const edge = inside?.rows && (delta < 0 ? inside.rows.first === lines.first : inside.rows.last === lines.last)
    if (inside) return (!!edge && FIXED.has(inside.block.name)) || library(target)
    const open = ENDS_AT_A_BLANK.has(verbatimBlockAt(state, last)?.name ?? '')
    const block = blockBeside(state, delta < 0 ? first : last, delta, open)
    if (state.readOnly) return library(target)
    if (block?.name !== 'FrontMatter' && movedWithFolds(target, first, last, delta)) return true
    if (!block) return library(settling(target))
    if (block.name === 'FrontMatter') return block.to === first.from - 1 || library(target)
    const lead = placeOf(state, delta < 0 ? first : doc.lineAt(block.from)).beside.trimEnd()
    const beyond = open && delta > 0 && isWritten(state, doc.lineAt(block.to).number + 1) ? `\n${lead}` : ''
    const moved = doc.sliceString(first.from, last.to) + beyond
    const over = isWritten(state, first.number - 1) ? `${lead}\n` : ''
    const under = isWritten(state, last.number + 1) ? `\n${lead}` : ''
    const held = block.to - block.from
    const shift = delta < 0 ? block.from - first.from : over.length + held + lead.length + 2
    settling(target, block).dispatch(
      state.update({
        changes:
          delta < 0
            ? [
                { from: block.from, insert: `${moved}\n${lead}\n` },
                { from: block.to, to: last.to, insert: under },
              ]
            : [
                { from: first.from, to: block.from, insert: over },
                { from: block.to, insert: `\n${lead}\n${moved}` },
              ],
        selection: EditorSelection.range(range.anchor + shift, range.head + shift),
        scrollIntoView: true,
        userEvent: 'move.line',
      }),
    )
    return true
  }
}
