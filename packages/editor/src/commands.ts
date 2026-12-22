import { ensureSyntaxTree, foldedRanges, syntaxTree } from '@codemirror/language'
import type { SyntaxNode, Tree } from '@lezer/common'
import { insertNewlineContinueMarkupCommand } from '@codemirror/lang-markdown'
import {
  ChangeSet,
  type ChangeSpec,
  EditorState,
  EditorSelection,
  type Line,
  MapMode,
  type SelectionRange,
  type StateCommand,
  type Text,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import { type Callout, calloutOf } from '@orden/markdown/callouts'
import { blockIdOf } from '@orden/markdown/links'
import { taskAt } from '@orden/markdown/tasks'
import { isWritten, writtenLine } from './block/span'
import {
  columnOf,
  heldTo,
  inCode,
  inVerbatimBlock,
  itemAbove,
  movedLead,
  offsetAt,
  PARSE_BUDGET,
  type Place,
  placeOf,
  quoteEnd,
  takesWords,
  tooDeep,
  treeTo,
  verbatimBlockAt,
  wholeBlocks,
} from './code'
import { isExternal } from './external'
import { marksAcross } from './line-door'
import { headingLevel } from './headings'
import { enclosing, enclosingNamed, linkAddress } from './nodes'

const SPACE = /^\s?$/u
const PUNCTUATION = /^[\p{P}\p{S}]$/u
export interface Span {
  from: number
  to: number
}
function plainIn(state: EditorState, run: Span, at: number): boolean {
  const node = syntaxTree(state).resolveInner(at, 1)
  return node.from === run.from && node.to === run.to
}
function flanks(state: EditorState, at: number, closing: boolean): boolean {
  const inside = state.doc.sliceString(closing ? at - 1 : at, closing ? at : at + 1)
  const outside = state.doc.sliceString(closing ? at : at - 1, closing ? at + 1 : at)
  if (SPACE.test(inside)) return false
  return !PUNCTUATION.test(inside) || SPACE.test(outside) || PUNCTUATION.test(outside)
}
export function splitPoints(
  state: EditorState,
  run: Span,
  words: Span,
  picked: Span,
): { close: number | null; open: number | null } {
  const doc = state.doc
  let close = picked.from
  while (close > words.from) {
    while (close > words.from && /\s/u.test(doc.sliceString(close - 1, close))) close--
    if (close > words.from && flanks(state, close, true)) break
    if (close > words.from && plainIn(state, run, close - 1)) close--
    else break
  }
  let open = picked.to
  while (open < words.to) {
    while (open < words.to && /\s/u.test(doc.sliceString(open, open + 1))) open++
    if (open < words.to && flanks(state, open, false)) break
    if (open < words.to && plainIn(state, run, open)) open++
    else break
  }
  return { close: close === words.from ? null : close, open: open === words.to ? null : open }
}
export function toggleWrap(before: string, after = before): StateCommand {
  const italic = before === '*' && after === '*'
  const across = before === after ? marksAcross(before) : null
  return (target) => {
    const { state, dispatch } = target
    if (across && state.selection.ranges.some((range) => spansLines(state, range))) return across(target)
    const update = state.changeByRange((range) => {
      const { from, to } = inside(state, range.from, range.to)
      const doc = state.doc
      if (!takesWords(state, from, to)) return { range }
      const leading = doc.sliceString(Math.max(0, from - before.length), from)
      const trailing = doc.sliceString(to, Math.min(doc.length, to + after.length))
      const line = doc.lineAt(from)
      const stars = italic ? (/\*+$/u.exec(line.text.slice(0, from - line.from))?.[0].length ?? 0) : 1
      if (leading === before && trailing === after && stars % 2 === 1) {
        return {
          changes: [
            { from: from - before.length, to: from },
            { from: to, to: to + after.length },
          ],
          range: EditorSelection.range(from - before.length, to - before.length),
        }
      }
      const run = from === to ? runAround(state, from, before, after) : null
      if (run && from === run.to - after.length) return { range: EditorSelection.cursor(run.to) }
      if (run) {
        return {
          changes: [
            { from: run.from, to: run.from + before.length },
            { from: run.to - after.length, to: run.to },
          ],
          range: EditorSelection.cursor(from - before.length),
        }
      }
      const holding = from < to ? runAround(state, from, before, after) : null
      if (holding && to <= holding.to - after.length) {
        const words = { from: holding.from + before.length, to: holding.to - after.length }
        const mark = doc.sliceString(holding.from, words.from)
        const { close, open } = splitPoints(state, holding, words, { from, to })
        const changes: ChangeSpec[] = [
          close === null ? { from: holding.from, to: words.from } : { from: close, insert: mark },
          open === null ? { from: words.to, to: holding.to } : { from: open, insert: mark },
        ]
        const set = state.changes(changes)
        return {
          changes: set,
          range: EditorSelection.range(set.mapPos(from, 1), set.mapPos(to, -1)),
        }
      }
      const text = doc.sliceString(from, to)
      const held = italic ? (/^\*+/u.exec(text)?.[0].length ?? 0) : 1
      if (
        text.length >= before.length + after.length &&
        text.startsWith(before) &&
        text.endsWith(after) &&
        held % 2 === 1
      ) {
        return {
          changes: { from, to, insert: text.slice(before.length, text.length - after.length) },
          range: EditorSelection.range(from, to - before.length - after.length),
        }
      }
      return {
        changes: { from, to, insert: before + text + after },
        range: EditorSelection.range(from + before.length, to + before.length),
      }
    })
    dispatch(state.update(update, { scrollIntoView: true, userEvent: 'input' }))
    return true
  }
}
const RUNS: Readonly<Record<string, { node: string; marks: readonly string[] }>> = {
  '**': { node: 'StrongEmphasis', marks: ['**', '__'] },
  '*': { node: 'Emphasis', marks: ['*', '_'] },
  '~~': { node: 'Strikethrough', marks: ['~~'] },
  '`': { node: 'InlineCode', marks: ['`'] },
}
function runAround(state: EditorState, at: number, before: string, after: string): { from: number; to: number } | null {
  const kind = before === after ? RUNS[before] : undefined
  if (!kind) return null
  const size = before.length
  for (const node of enclosing(syntaxTree(state).resolveInner(at, 0))) {
    if (node.name !== kind.node) continue
    if (at < node.from + size || at > node.to - size) continue
    const opens = state.doc.sliceString(node.from, node.from + size)
    const closes = state.doc.sliceString(node.to - size, node.to)
    const inner = state.doc.sliceString(node.from + size, node.to - size)
    if (opens !== closes || !kind.marks.includes(opens)) continue
    if (kind.node === 'InlineCode' && (inner.startsWith('`') || inner.endsWith('`'))) continue
    return { from: node.from, to: node.to }
  }
  return null
}
export function spansLines(state: EditorState, range: SelectionRange): boolean {
  const { from, to } = inside(state, range.from, range.to)
  return state.doc.lineAt(from).number !== state.doc.lineAt(to).number
}
export const OPENING =
  /^(?:[ \t]*(?:>[ \t]?)+[ \t]*\[![^\]\s]+\][+-]?[ \t]*|[ \t]*(?:>[ \t]?)*[ \t]*(?:#{1,6}[ \t]+|(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?|\[\^[^\]\s]+\]:[ \t]*)?)/u
function pastOpening(state: EditorState, start: number, end: number): number {
  const first = state.doc.lineAt(start)
  if (inCode(state, first.from)) return start
  const words = first.from + (OPENING.exec(first.text)?.[0].length ?? 0)
  return start <= words && end > words ? words : start
}
export function inside(state: EditorState, from: number, to: number): { from: number; to: number } {
  const text = state.doc.sliceString(from, to)
  const kept = text.trim()
  if (!kept) return { from, to }
  const end = from + text.indexOf(kept) + kept.length
  const start = pastOpening(state, from + text.indexOf(kept), end)
  const line = state.doc.lineAt(end)
  const id = blockIdOf(line.text)
  if (!id || end !== line.from + line.text.trimEnd().length) return { from: start, to: end }
  const words = state.doc.sliceString(start, end - id.length - 1).trimEnd()
  return { from: start, to: words ? start + words.length : end }
}
export interface Lines {
  first: number
  last: number
}
export function linesOf(state: EditorState, from: number, to: number): Lines {
  const first = state.doc.lineAt(from).number
  const end = state.doc.lineAt(to)
  const last = to > from && to === end.from && end.number > first ? end.number - 1 : end.number
  return { first, last }
}
export function selectedLines(state: Parameters<StateCommand>[0]['state']) {
  const numbers = new Set<number>()
  for (const range of state.selection.ranges) {
    const { first, last } = linesOf(state, range.from, range.to)
    for (let line = first; line <= last; line++) numbers.add(line)
  }
  return [...numbers].map((number) => state.doc.line(number))
}
const HEADING = /^(#{1,6})\s+/
function headingOf(text: string): { level: number; length: number } {
  const match = HEADING.exec(text)
  const hashes = match?.[1]
  if (!match || hashes === undefined) return { level: 0, length: 0 }
  return { level: hashes.length, length: match[0].length }
}
interface Words {
  from: number
  text: string
}
const CALLOUT_MARK = /^\[![^\]\s]+\][+-]?[ \t]*/
const ITEM_HEADING = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?=#{1,6}(?:[ \t]|$))/
function inItemBody(state: EditorState, line: Line): boolean {
  const start = line.from + line.text.length - line.text.trimStart().length
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(start, 1); node; node = node.parent) {
    if (node.name === 'ListItem' && node.from < line.from) return true
  }
  return false
}
function wordsOfLine(state: EditorState, line: Line): Words {
  const quoted = (QUOTED.exec(line.text)?.[0] ?? '').length
  const callout = quoted ? (CALLOUT_MARK.exec(line.text.slice(quoted))?.[0].length ?? 0) : 0
  const quote = quoted + callout
  const rest = line.text.slice(quote)
  const item = ITEM_HEADING.exec(rest)?.[0].length ?? 0
  const indent = !item && inItemBody(state, line) ? rest.length - rest.trimStart().length : 0
  const from = quote + item + indent
  return { from: line.from + from, text: line.text.slice(from) }
}
function withCaretAfter(state: EditorState, changes: ChangeSpec[]) {
  const set = state.changes(changes)
  return state.update({ changes: set, selection: state.selection.map(set, 1), userEvent: 'input' })
}
function headingLines(state: EditorState): Words[] {
  const lines = selectedLines(state).filter((line) => !inVerbatimBlock(state, line))
  if (lines.length < 2) return lines.map((line) => wordsOfLine(state, line))
  const written = lines.filter((line) => line.text.trim() !== '')
  return (written.length ? written : lines).map((line) => wordsOfLine(state, line))
}
export const ENDS_AT_A_BLANK = new Set(['Table', 'HTMLBlock', 'CommentBlock'])
const caretIn = (range: SelectionRange) => (range.empty ? [range.head] : [])
function inItsItem(writesAt: (range: SelectionRange) => number[], command: StateCommand): StateCommand {
  return (target) => {
    const { state } = target
    const numbers = new Set(state.selection.ranges.flatMap(writesAt).map((at) => state.doc.lineAt(at).number))
    const pads = state.changes(
      [...numbers].map((number) => {
        const line = state.doc.line(number)
        const item = enclosingNamed(treeTo(state, line.to).resolveInner(line.from, 1), 'ListItem')
        if (!item || item.from >= line.from || isWritten(state, number)) return []
        const { under } = placeOf(state, state.doc.lineAt(item.from))
        const above = verbatimBlockAt(state, state.doc.line(number - 1))
        const apart = state.selection.main.empty && !!above && ENDS_AT_A_BLANK.has(above.name)
        return { from: line.to, insert: apart ? `\n${under}` : under.slice(line.length) }
      }),
    )
    if (pads.empty) return command(target)
    const padded = state.update({ changes: pads, selection: state.selection.map(pads, 1), filter: false }).state
    const dispatch = ({ docChanged, changes, newSelection: selection }: Transaction) => {
      if (!docChanged) return
      target.dispatch(
        state.update({ changes: pads.compose(changes), selection, scrollIntoView: true, userEvent: 'input' }),
      )
    }
    return command({ state: padded, dispatch })
  }
}
export function setHeading(level: number): StateCommand {
  return inItsItem(caretIn, ({ state, dispatch }) => {
    const lines = headingLines(state)
    const already = level > 0 && lines.every((line) => headingOf(line.text).level === level)
    const insert = level && !already ? `${'#'.repeat(level)} ` : ''
    const changes: ChangeSpec[] = lines.map((line) => {
      const item = insert ? (ITEM_MARKER.exec(line.text)?.[0].length ?? 0) : 0
      return { from: line.from, to: line.from + (item || headingOf(line.text).length), insert }
    })
    dispatch(withCaretAfter(state, changes))
    return true
  })
}
const ITEM_MARKER = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/
export function shiftHeading(delta: number): StateCommand {
  return inItsItem(caretIn, ({ state, dispatch }) => {
    const changes: ChangeSpec[] = headingLines(state).map((line) => {
      const existing = headingOf(line.text)
      const next = Math.min(6, Math.max(0, existing.level + delta))
      const item = next && !existing.level ? (ITEM_MARKER.exec(line.text)?.[0].length ?? 0) : 0
      return {
        from: line.from,
        to: line.from + (item || existing.length),
        insert: next ? `${'#'.repeat(next)} ` : '',
      }
    })
    dispatch(withCaretAfter(state, changes))
    return true
  })
}
const QUOTE_MARK = /^([ \t]*)>[ \t]?/
function quoteColumn(state: EditorState, first: Line, last: Line): number {
  const tree = treeTo(state, last.to)
  const start = first.from + (INDENT.exec(first.text)?.[0].length ?? 0)
  for (let node: SyntaxNode | null = tree.resolveInner(start, 1); node; node = node.parent) {
    if (node.name !== 'ListItem' || node.from >= first.from || node.to < last.from) continue
    return columnOf(MARKER.exec(state.doc.lineAt(node.from).text)?.[0] ?? '')
  }
  return 0
}
function runsOf(lines: Line[]): Line[][] {
  const runs: Line[][] = []
  for (const line of lines) {
    const run = runs.at(-1)
    if (run && run.at(-1)?.number === line.number - 1) run.push(line)
    else runs.push([line])
  }
  return runs
}
export const toggleQuote: StateCommand = ({ state, dispatch }) => {
  const lines = wholeBlocks(state, selectedLines(state))
  if (!lines.length) return false
  const allQuoted = lines.every((line) => QUOTE_MARK.test(line.text))
  const changes: ChangeSpec[] = runsOf(lines).flatMap((run) => {
    const [first] = run
    const last = run.at(-1)
    const column = first && last ? quoteColumn(state, first, last) : 0
    return run.map((line): ChangeSpec => {
      const existing = QUOTE_MARK.exec(line.text)
      if (existing) {
        const lead = existing[1] ?? ''
        const end = existing[0].length
        if (allQuoted) return { from: line.from + lead.length, to: line.from + end, insert: '' }
        if (columnOf(lead) > column) {
          return { from: line.from + offsetAt(line.text, column), insert: '> ' }
        }
        return { from: line.from + lead.length, to: line.from + end, insert: '> ' }
      }
      const at = offsetAt(line.text, column)
      const pad = line.text.trim() ? 0 : column - columnOf(line.text.slice(0, at))
      return { from: line.from + at, insert: `${' '.repeat(Math.max(0, pad))}> ` }
    })
  })
  dispatch(withCaretAfter(state, changes))
  return true
}
const MARKER = /^\s*(?:[-*+]|\d+[.)])\s+/
const INDENT = /^\s*/
const QUOTED = /^(?:[ \t]*>[ \t]?)*/
const NO_TASK_HERE = new Set([
  'Table',
  'Blockquote',
  'HTMLBlock',
  'CommentBlock',
  'FrontMatter',
  'BlockMath',
  'LinkReference',
  'HorizontalRule',
])
const CODE_BLOCKS = new Set(['FencedCode', 'CodeBlock'])
function taskable(state: EditorState, line: Line): boolean {
  const quoted = quotedLine(line)
  const start = quoted.from + quoted.space.length
  for (const node of enclosing(syntaxTree(state).resolveInner(start, 1))) {
    if (CODE_BLOCKS.has(node.name)) return false
    if (NO_TASK_HERE.has(node.name) || headingLevel(node.name) !== null) return false
  }
  return true
}
function taskLines(state: EditorState): Line[] {
  const chosen = selectedLines(state)
  const written = chosen.filter((line) => line.text.trim())
  if (!written.length) return chosen
  const own = written.filter((line) => !carriedIn(state, quotedLine(line)))
  return own.length ? own : written
}
export const toggleTask = inItsItem(caretIn, ({ state, dispatch }) => {
  const changes: ChangeSpec[] = []
  for (const line of taskLines(state)) {
    if (!taskable(state, line)) continue
    const task = taskAt(line.text)
    if (task) {
      const at = line.from + task.box + 1
      changes.push({ from: at, to: at + task.mark.length, insert: task.done ? ' ' : 'x' })
      continue
    }
    const indent = (INDENT.exec(line.text)?.[0] ?? '').length
    const marker = MARKER.exec(line.text)?.[0].length ?? indent
    changes.push({ from: line.from + indent, to: line.from + marker, insert: '- [ ] ' })
  }
  if (!changes.length) return false
  dispatch(withCaretAfter(state, changes))
  return true
})
export const tickTaskAtCaret: StateCommand = (target) => {
  const { state } = target
  const { main } = state.selection
  const line = state.doc.lineAt(main.head)
  if (state.selection.ranges.length > 1 || main.from < line.from || main.to > line.to) return false
  if (!taskAt(line.text) || !taskable(state, line)) return false
  return toggleTask(target)
}
const NUMBERED = /^\s*\d+[.)]\s+/
const BULLETED = /^\s*[-*+]\s+/
interface Quoted {
  start: number
  from: number
  depth: number
  levels: number[]
  text: string
  space: string
  column: number
}
const QUOTE_LEVEL = /([ \t]*)>[ \t]?/y
function quotedLine(line: Line): Quoted {
  const levels: number[] = []
  let at = 0
  QUOTE_LEVEL.lastIndex = 0
  for (let found = QUOTE_LEVEL.exec(line.text); found; found = QUOTE_LEVEL.exec(line.text)) {
    levels.push(columnOf(found[1] ?? ''))
    at = QUOTE_LEVEL.lastIndex
  }
  const text = line.text.slice(at)
  const space = INDENT.exec(text)?.[0] ?? ''
  const column = columnOf(space)
  return {
    start: line.from,
    from: line.from + at,
    depth: levels.length,
    levels: [...levels, column],
    text,
    space,
    column,
  }
}
function encloses(outer: number[], inner: number[], orSibling: boolean): boolean {
  const last = outer.length - 1
  if (last >= inner.length) return false
  for (let at = 0; at < last; at++) if (outer[at] !== inner[at]) return false
  const own = outer[last] ?? 0
  const theirs = inner[last] ?? 0
  return own < theirs || (orSibling && last === inner.length - 1 && own === theirs)
}
function itemContent(state: EditorState, line: Quoted): number | null {
  const tree = treeTo(state, line.start + line.text.length)
  const at = line.from + line.space.length
  for (let node: SyntaxNode | null = tree.resolveInner(at, 1); node; node = node.parent) {
    if (node.name !== 'ListItem') continue
    if (node.from >= line.start) return null
    const item = quotedLine(state.doc.lineAt(node.from))
    if (line.depth < item.depth) return null
    const content = columnOf(MARKER.exec(item.text)?.[0] ?? item.space)
    const column = line.depth === item.depth ? line.column : (line.levels[item.depth] ?? 0)
    if (column >= content) return content
  }
  return null
}
function carriedIn(state: EditorState, line: Quoted): boolean {
  return itemContent(state, line) !== null
}
const HELD = new Set(['FencedCode', 'CodeBlock', 'Table', 'BlockMath', 'HTMLBlock', 'CommentBlock', 'FrontMatter'])
const SINGLE_LINE_FREE = new Set(['HTMLBlock', 'CommentBlock'])
function inBlock(state: EditorState, line: Quoted): boolean {
  const tree = treeTo(state, line.start + line.text.length)
  const block = enclosingNamed(tree.resolveInner(line.from + line.space.length, 1), HELD)
  if (!block) return false
  if (!SINGLE_LINE_FREE.has(block.name)) return true
  return state.doc.lineAt(block.from).number !== state.doc.lineAt(block.to).number
}
function toggleList(own: RegExp, markerFor: (count: number) => string, boxed = false): StateCommand {
  return inItsItem(caretIn, ({ state, dispatch }) => {
    const chosen = selectedLines(state)
    const quoted = chosen.map(quotedLine)
    const written = quoted.filter((line) => line.text.trim())
    const free = written.filter((line) => !inBlock(state, line))
    const listed = free.filter((line) => !carriedIn(state, line))
    const items = listed.length ? listed : free
    if (written.length && !items.length) return false
    if (!written.length && quoted.every((line) => inBlock(state, line))) return false
    const skipsBlank = written.length > 0
    const lines = skipsBlank ? items : quoted
    const off = lines.every((line) => own.test(line.text))
    const picked = new Set(lines.map((line) => line.start))
    const last = chosen.at(-1)?.number ?? 0
    const counts = new Map<string, { levels: number[]; count: number }>()
    const changes: ChangeSpec[] = []
    const drop = (line: Quoted, orSibling: boolean) => {
      for (const [key, one] of counts) if (!encloses(one.levels, line.levels, orSibling)) counts.delete(key)
    }
    const first = chosen[0]?.number ?? 1
    for (let number = first; number <= last; number++) {
      const line = quotedLine(state.doc.line(number))
      const chose = picked.has(line.start)
      if (!line.text.trim() && (skipsBlank || !chose)) continue
      const key = line.levels.join(',')
      if (!chose) {
        drop(line, false)
        if (own.test(line.text) && !inBlock(state, line)) counts.set(key, { levels: line.levels, count: 1 })
        continue
      }
      drop(line, true)
      const count = (counts.get(key)?.count ?? 0) + 1
      counts.set(key, { levels: line.levels, count })
      const marked = MARKER.exec(line.text)?.[0].length ?? line.space.length
      const task = off || boxed ? taskAt(line.text) : null
      const to = line.from + Math.max(task?.marker ?? 0, marked)
      changes.push({ from: line.from + line.space.length, to, insert: off ? '' : markerFor(count) })
    }
    dispatch(withCaretAfter(state, changes))
    return true
  })
}
export const toggleBulletList = toggleList(BULLETED, () => '- ')
export const toggleOrderedList = toggleList(NUMBERED, (count) => `${count}. `)
const TASK_ITEM = /^\s*(?:[-*+]|\d+[.)])[ \t]+\[.\](?:[ \t]|$)/
export const toggleTaskList = toggleList(TASK_ITEM, () => '- [ ] ', true)
interface Block {
  text: string
  caret: number
}
interface Room {
  wrap?: (selected: string) => Block
  above?: boolean
  below?: boolean
  leavesQuote?: boolean
}
const APART = /^(?:#{1,6}\s|\|)/
const structured = (state: EditorState, line: Line, place: Place): boolean =>
  !!state.sliceDoc(line.from, place.words).trim() || APART.test(state.sliceDoc(place.words, line.to))
const endsIn =
  ({ wrap }: Room) =>
  ({ from, to }: SelectionRange) =>
    wrap ? [from, to] : [to]
const insertBlock = (build: () => Block, room: Room = {}): StateCommand =>
  inItsItem(endsIn(room), ({ state, dispatch }) => {
    const range = state.selection.main
    const first = state.doc.lineAt(range.from)
    const last = state.doc.lineAt(range.to)
    const [top, bottom] = [placeOf(state, first), placeOf(state, last)]
    const starts = range.from <= top.opens
    const within = [...enclosing(syntaxTree(state).resolveInner(last.to, -1))]
    const quote = room.leavesQuote ? within.filter((node) => node.name === 'Blockquote').at(-1) : undefined
    const around = quote ?? verbatimBlockAt(state, last)
    const ahead = around && around.name !== 'FrontMatter' && around.from >= last.from && range.to <= bottom.opens
    const code = around?.name === 'CodeBlock'
    const holder = around && (code || (!ahead && (around.from < range.from || around.to > range.to))) ? around : null
    const cut = verbatimBlockAt(state, first)
    const splits =
      (!!cut && cut.from < range.from && cut.to < range.to) ||
      (!range.empty &&
        within.some((node) => node.name === 'ListItem' && node.from >= range.from && node.to > last.to)) ||
      (!starts && structured(state, first, top)) ||
      (range.to < last.to && structured(state, last, bottom) && !(starts && range.empty))
    const wrap = holder || splits || range.empty ? undefined : room.wrap
    const line = holder ? state.doc.lineAt(holder.to) : wrap ? first : last
    const place = holder ? placeOf(state, state.doc.lineAt(holder.from)) : wrap ? top : bottom
    const caretAt = wrap ? range.from : range.to
    const from = holder || splits ? line.to : Math.max(caretAt, starts ? place.opens : 0)
    const to = wrap ? range.to - (range.to === last.from ? 1 : 0) : from
    const outside = holder ? holder === quote : wrap ? starts : from === place.opens
    const lead = outside ? place.beside : place.under.slice(0, code ? -4 : undefined)
    const next = `\n${lead}`
    const blank = `\n${lead.trimEnd()}`
    const { text, caret } = wrap ? wrap(state.sliceDoc(from, to).replaceAll(next, '\n')) : build()
    const fresh = !holder && (from === place.opens || !state.sliceDoc(place.words, line.to).trim())
    const begun = place.opens < place.words || !isWritten(state, line.number - 1)
    const before = holder ?? (line.number > 1 && verbatimBlockAt(state, state.doc.line(line.number - 1)))
    const apart = !!room.above || (!!before && ENDS_AT_A_BLANK.has(before.name))
    const above = fresh ? (apart && !begun ? next : '') : (apart ? blank : '') + next
    const end = state.doc.lineAt(to)
    const ended = text.endsWith('\n')
    const goesOn = ended ? (room.below ? next : '') : (room.below ? blank : '') + next
    const below = to < end.to ? goesOn : room.below && !ended && isWritten(state, end.number + 1) ? blank : ''
    const led = text.replaceAll('\n', next)
    dispatch(
      state.update({
        changes: { from, to, insert: above + led + below },
        selection: { anchor: from + above.length + text.slice(0, caret).replaceAll('\n', next).length },
        scrollIntoView: true,
        userEvent: 'input',
      }),
    )
    return true
  })
function fenceFor(words: string): string {
  const longest = words
    .split('\n')
    .map((line) => /^ {0,3}(`+)/.exec(line)?.[1]?.length ?? 0)
    .reduce((high, one) => Math.max(high, one), 2)
  return '`'.repeat(longest + 1)
}
export const insertCodeFence = insertBlock(() => ({ text: '```\n\n```', caret: 3 }), {
  wrap: (selected) => {
    const fence = fenceFor(selected)
    return { text: `${fence}\n${selected}\n${fence}`, caret: fence.length }
  },
})
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/
function fenceOf(text: string): { mark: string; info: string } | null {
  const match = FENCE.exec(text)
  const mark = match?.[1]
  const info = match?.[2]
  if (mark === undefined || info === undefined) return null
  if (mark.startsWith('`') && info.includes('`')) return null
  return { mark, info: info.trim() }
}
const EMPTY_QUOTE = /^ {0,3}((?:> ?)+)$/
const VERBATIM = new Set(['HTMLBlock', 'CommentBlock', 'BlockMath'])
function notQuoted(state: EditorState, line: Line): boolean {
  if (inCode(state, line.to, -1)) return true
  return enclosingNamed(syntaxTree(state).resolveInner(line.to, -1), VERBATIM) !== null
}
export const leaveQuote: StateCommand = ({ state, dispatch }) => {
  const range = state.selection.main
  if (!range.empty) return false
  const line = state.doc.lineAt(range.head)
  if (range.head !== line.to) return false
  const marks = EMPTY_QUOTE.exec(line.text)?.[1]
  if (marks === undefined || notQuoted(state, line)) return false
  const levels = marks.split('>').length - 1
  const lead = levels > 1 ? `${'> '.repeat(levels - 1).trimEnd()} ` : ''
  const left = state.update({ changes: { from: line.from, to: line.to, insert: lead } })
  const apart = apartFromWords(left.newDoc, line.from + lead.length)
  const kept = (apart?.above ?? '') + lead
  dispatch(
    state.update({
      changes: { from: line.from, to: line.to, insert: kept + (apart?.below ?? '') },
      selection: { anchor: line.from + kept.length },
      scrollIntoView: true,
      userEvent: 'input',
    }),
  )
  return true
}
const CONTAINER = /^(?:[ \t]*>[ \t]?)*(?:[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+)?/
function heldIn(prefix: string): string {
  return prefix.replace(/(?:[-*+]|\d{1,9}[.)])(?=[ \t]+$)/, (marker) => ' '.repeat(marker.length))
}
function fenceLine(text: string): { pad: string; rest: string } {
  const prefix = CONTAINER.exec(text)?.[0] ?? ''
  const rest = text.slice(prefix.length)
  return { pad: heldIn(prefix) + (/^ {0,3}/.exec(rest)?.[0] ?? ''), rest }
}
const NOT_PROSE = new Set(['CodeBlock', 'HTMLBlock', 'CommentBlock', 'Comment', 'BlockMath', 'FrontMatter'])
function opensUnclosedFence(state: EditorState, line: Line): boolean {
  const tree = ensureSyntaxTree(state, state.doc.length, 50)
  if (!tree) return false
  const here = tree.resolveInner(line.to, -1)
  const code = enclosingNamed(here, 'FencedCode')
  if (!code) return enclosingNamed(here, NOT_PROSE) === null
  if (state.doc.lineAt(code.from).number !== line.number) return false
  if (code.getChildren('CodeMark').length < 2) return true
  return (
    takesALaterOpener(state, line, state.doc.lineAt(code.to).number) ||
    leavesALaterFenceOpen(state, tree, state.doc.lineAt(code.to).number)
  )
}
function leavesALaterFenceOpen(state: EditorState, tree: Tree, closer: number): boolean {
  for (let number = closer + 1; number <= state.doc.lines; number++) {
    const line = state.doc.line(number)
    if (!fenceOf(fenceLine(line.text).rest.trimStart())) continue
    const code = enclosingNamed(tree.resolveInner(line.to, -1), 'FencedCode')
    if (!code || code.getChildren('CodeMark').length < 2) return true
    number = state.doc.lineAt(code.to).number
  }
  return false
}
function takesALaterOpener(state: EditorState, line: Line, closer: number): boolean {
  const own = fenceOf(fenceLine(line.text).rest)
  if (!own) return false
  for (let number = line.number + 1; number < closer; number++) {
    const later = fenceOf(fenceLine(state.doc.line(number).text).rest.trimStart())
    if (later?.info && later.mark.startsWith(own.mark)) return true
  }
  return false
}
export const closeFence: StateCommand = ({ state, dispatch }) => {
  const range = state.selection.main
  if (!range.empty) return false
  const line = state.doc.lineAt(range.head)
  if (range.head !== line.to) return false
  const { pad, rest } = fenceLine(line.text)
  const fence = fenceOf(rest)
  if (!fence) return false
  if (!opensUnclosedFence(state, line)) return false
  dispatch(
    state.update({
      changes: { from: line.to, insert: `\n${pad}\n${pad}${fence.mark}` },
      selection: { anchor: line.to + 1 + pad.length },
      scrollIntoView: true,
      userEvent: 'input',
    }),
  )
  return true
}
const HOLDERS = new Set(['Blockquote', 'ListItem'])
function heldCode(state: EditorState, pos: number): SyntaxNode | null {
  const code = enclosingNamed(syntaxTree(state).resolveInner(pos, -1), 'FencedCode')
  return code && enclosingNamed(code, HOLDERS) ? code : null
}
export const continueInCode: StateCommand = ({ state, dispatch }) => {
  if (!state.selection.ranges.every((range) => heldCode(state, range.head))) return false
  const update = state.changeByRange((range) => {
    const code = heldCode(state, range.head)
    const opener = state.doc.lineAt(code?.from ?? range.head)
    const line = state.doc.lineAt(range.head)
    const own = fenceLine(line.text)
    const first = line.number === opener.number
    const held = heldIn(opener.text.slice(0, (code?.from ?? opener.from) - opener.from))
    const pad = first || line.text.trim() === '' ? held : own.pad
    const indent = first ? '' : (/^[ \t]*/.exec(line.text.slice(own.pad.length))?.[0] ?? '')
    const insert = `\n${pad}${indent}`
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.cursor(range.from + insert.length),
    }
  })
  dispatch(state.update(update, { scrollIntoView: true, userEvent: 'input' }))
  return true
}
export const insertMathBlock = insertBlock(() => ({ text: '$$\n\n$$', caret: 3 }), {
  wrap: (selected) => ({ text: `$$\n${selected}\n$$`, caret: selected.length + 3 }),
})
export const insertChart = insertBlock(() => ({
  text: '```chart\ntype: bar\ntitle: \nlabels: [one, two, three]\nseries:\n  - data: [1, 2, 3]\n```\n',
  caret: 26,
}))
export const insertAiBlock = insertBlock(() => ({ text: '```ai\n\n```\n', caret: 6 }))
export const insertHorizontalRule = insertBlock(() => ({ text: '---\n', caret: 4 }), {
  above: true,
})
export const insertCallout = insertBlock(() => ({ text: '> [!NOTE]\n> ', caret: 12 }), {
  below: true,
  wrap: (selected) => {
    const text = `> [!NOTE]\n${selected
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n')}`
    return { text, caret: text.length }
  },
})
function calloutAt(state: EditorState): { line: Line; at: number; callout: Callout } | null {
  const doc = state.doc
  for (let number = doc.lineAt(state.selection.main.head).number; number >= 1; number--) {
    const line = doc.line(number)
    if (!/^[ \t]*>/.test(line.text)) return null
    const at = line.text.indexOf('[!')
    if (at < 0 || !/^[ \t>]*$/.test(line.text.slice(0, at))) continue
    const callout = calloutOf(line.text.slice(at))
    if (callout) return { line, at, callout }
  }
  return null
}
export function calloutSign(state: EditorState): '+' | '-' | '' | null {
  const found = calloutAt(state)
  if (!found) return null
  return found.callout.foldable ? (found.callout.folded ? '-' : '+') : ''
}
export const setCalloutSign =
  (sign: '+' | '-'): StateCommand =>
  ({ state, dispatch }) => {
    const found = calloutAt(state)
    if (!found) return false
    const { line, at, callout } = found
    const closed = line.text.indexOf(']', at)
    if (closed < 0) return false
    const from = line.from + closed + 1
    const held = callout.foldable ? 1 : 0
    const insert = callout.foldable && (callout.folded ? '-' : '+') === sign ? '' : sign
    dispatch(state.update({ changes: { from, to: from + held, insert }, userEvent: 'input' }))
    return true
  }
export const insertToc = insertBlock(() => ({ text: '[toc]\n', caret: 6 }))
export const insertFootnote: StateCommand = ({ state, dispatch }) => {
  const at = state.selection.main.to
  if (!takesWords(state, at)) return false
  const text = state.doc.toString()
  const used = new Set([...text.matchAll(/\[\^([^\]\s]+)\]/g)].map((found) => found[1]))
  let number = 1
  while (used.has(String(number))) number++
  const label = `[^${number}]`
  const end = Math.max(at, text.trimEnd().length)
  const definition = `\n\n${label}: `
  dispatch(
    state.update({
      changes: [
        { from: at, insert: label },
        { from: end, to: state.doc.length, insert: definition },
      ],
      selection: EditorSelection.cursor(end + label.length + definition.length),
      scrollIntoView: true,
      userEvent: 'input',
    }),
  )
  return true
}
export const insertComment = toggleWrap('<!-- ', ' -->')
export const insertPageBreak = insertBlock(
  () => ({ text: '<div style="page-break-after: always;"></div>\n', caret: 45 }),
  { below: true, leavesQuote: true },
)
export function insertTable(rows = 2, columns = 2, named = true): StateCommand {
  const header = `| ${Array.from({ length: columns }, (_, i) => (named ? `Column ${i + 1}` : '   ')).join(' | ')} |`
  const divider = `| ${Array.from({ length: columns }, () => '---').join(' | ')} |`
  const body = Array.from({ length: rows }, () => `| ${Array.from({ length: columns }, () => '   ').join(' | ')} |`)
  const block = insertBlock(() => ({ text: [header, divider, ...body].join('\n'), caret: 2 }), {
    above: true,
    below: true,
  })
  return (target) => {
    const line = target.state.doc.lineAt(target.state.selection.main.head)
    return verbatimBlockAt(target.state, line)?.name !== 'Table' && block(target)
  }
}
function linkHolding(state: EditorState, at: number): SelectionRange | null {
  const node = enclosingNamed(syntaxTree(state).resolveInner(at, 0), LINK_HOLDERS)
  if (!node || at <= node.from || at >= node.to) return null
  if (node.name === 'Wikilink') {
    const marks = node.getChildren('WikilinkMark')
    const open = marks[0]
    const close = marks.at(-1)
    return open && close && open !== close ? EditorSelection.range(open.to, close.from) : null
  }
  const address = linkAddress(node)
  if (address) return EditorSelection.range(address.from, address.to)
  const opening = node.getChildren('LinkMark')[2]
  return opening ? EditorSelection.cursor(opening.to) : null
}
const LINK_HOLDERS = new Set(['Link', 'Wikilink'])
function wrapped(bang: '' | '!'): StateCommand {
  return ({ state, dispatch }) => {
    const update = state.changeByRange((range) => {
      const held = range.empty ? linkHolding(state, range.head) : null
      if (held) return { range: held }
      const { from, to } = range.empty ? range : inside(state, range.from, range.to)
      if (!takesWords(state, from, to)) return { range }
      const label = state.doc.sliceString(from, to)
      const insert = `${bang}[${label}]()`
      return {
        changes: { from, to, insert },
        range: EditorSelection.cursor(from + insert.length - 1),
      }
    })
    dispatch(state.update(update, { scrollIntoView: true, userEvent: 'input' }))
    return true
  }
}
export const insertLink = wrapped('')
export const insertImage = wrapped('!')
const continueMarkup = insertNewlineContinueMarkupCommand({ nonTightLists: false })
const ORDERED_TASK = /^(?:[ \t]*>[ \t]?)*[ \t]*\d{1,9}[.)][ \t]+\[.\]/u
const FRESH_NUMBER = /^(?:[ \t]*>[ \t]?)*[ \t]*\d{1,9}[.)] $/u
const EMPTY_ORDERED_TASK = /^((?:[ \t]*>[ \t]?)*)[ \t]*\d{1,9}[.)][ \t]+\[.\][ \t]*$/u
function endEmptyTask(state: EditorState): TransactionSpec | null {
  const range = state.selection.main
  if (state.selection.ranges.length > 1 || !range.empty) return null
  const line = state.doc.lineAt(range.head)
  const quote = EMPTY_ORDERED_TASK.exec(line.text)?.[1]
  if (quote === undefined || range.head !== line.to || inCode(state, line.from)) return null
  const left = state.update({ changes: { from: line.from, to: line.to, insert: quote } })
  const apart = apartFromWords(left.newDoc, line.from + quote.length)
  const insert = (apart?.above ?? '') + quote
  return {
    changes: { from: line.from, to: line.to, insert: insert + (apart?.below ?? '') },
    selection: { anchor: line.from + insert.length },
    userEvent: 'input',
  }
}
const QUOTED_LEAD = /^(?:[ \t]*>[ \t]?)*/u
function hasWords(doc: Text, number: number): boolean {
  if (number < 1 || number > doc.lines) return false
  return !!doc.line(number).text.replace(QUOTED_LEAD, '').trim()
}
function apartFromWords(doc: Text, head: number): { above: string; below: string } | null {
  const line = doc.lineAt(head)
  const lead = QUOTED_LEAD.exec(line.text)?.[0] ?? ''
  if (head !== line.to || line.text !== lead) return null
  const blank = lead.trimEnd()
  const above = hasWords(doc, line.number - 1) ? `${blank}\n` : ''
  const below = above && hasWords(doc, line.number + 1) ? `\n${blank}` : ''
  return above ? { above, below } : null
}
const ITEM_LEAD = /^(?:[ \t]*>[ \t]?)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[.\][ \t]+)?$/u
function opensListUnderWords(state: EditorState, line: Line, at: number): boolean {
  if (!ITEM_LEAD.test(state.doc.sliceString(line.from, at))) return false
  if (!state.doc.sliceString(at, line.to).trim() || line.number < 2) return false
  if (
    !state.doc
      .line(line.number - 1)
      .text.replace(QUOTED_LEAD, '')
      .trim()
  )
    return false
  const item = enclosingNamed(syntaxTree(state).resolveInner(at, -1), 'ListItem')
  return item !== null && item.from >= line.from && item.prevSibling === null
}
function foldAfterCaret(state: EditorState): { from: number; to: number } | null {
  const main = state.selection.main
  if (state.selection.ranges.length > 1 || !main.empty) return null
  if (main.head !== state.doc.lineAt(main.head).to) return null
  let found: { from: number; to: number } | null = null
  foldedRanges(state).between(main.head, main.head, (from, to) => {
    if (from === main.head && !found) found = { from, to }
  })
  return found
}
function pastFold(made: Transaction, fold: { from: number; to: number }): Transaction {
  const changes: { from: number; to: number; insert: string }[] = []
  made.changes.iterChanges((from, to, _fromB, _toB, text) => {
    changes.push({ from, to, insert: text.toString() })
  })
  const lineStart = made.startState.doc.lineAt(fold.from).from
  const opened = changes.find(
    (one) => one.to === fold.from && one.from >= lineStart && !made.startState.sliceDoc(one.from, one.to).trim(),
  )
  if (!opened || changes.some((one) => one !== opened && one.from < fold.to)) return made
  const offset = made.newSelection.main.head - made.changes.mapPos(opened.from, -1)
  const moved = ChangeSet.of(
    changes.flatMap((one) =>
      one === opened
        ? [
            { from: one.from, to: one.to, insert: '' },
            { from: fold.to, to: fold.to, insert: one.insert },
          ]
        : [one],
    ),
    made.startState.doc.length,
  )
  return made.startState.update({
    changes: moved,
    selection: EditorSelection.cursor(moved.mapPos(fold.to, -1) + offset),
    scrollIntoView: true,
    userEvent: 'input',
  })
}
export const continueLists: StateCommand = (target) => {
  const fold = foldAfterCaret(target.state)
  if (!fold) return continueListsAt(target)
  const past = {
    state: target.state,
    dispatch: (made: Transaction) => target.dispatch(pastFold(made, fold)),
  }
  const heading = FOLD_OPENER.exec(target.state.doc.lineAt(fold.from).text)?.[2] !== undefined
  if (!heading && continueListsAt(past)) return true
  const below = belowFold(target.state, fold)
  if (!below) return false
  target.dispatch(target.state.update(below))
  return true
}
const FOLD_OPENER = /^([ \t>]*)(?:(#{1,6})(?:[ \t]|$)|`{3,}|~{3,})/
function belowFold(state: EditorState, fold: { from: number; to: number }): TransactionSpec | null {
  const opener = FOLD_OPENER.exec(state.doc.lineAt(fold.from).text)
  if (!opener) return null
  const lead = opener[1] ?? ''
  const words = (line: Line | null) => !!line?.text.replace(/^[ \t>]*/, '').trim()
  const last = state.doc.lineAt(fold.to)
  const next = last.number < state.doc.lines ? state.doc.line(last.number + 1) : null
  const heading = opener[2] !== undefined
  const blank = `\n${lead.trimEnd()}`
  const midLine = fold.to < last.to
  const above = heading && !midLine && words(last) ? blank : ''
  const cut = last.text.slice(0, fold.to - last.from)
  const under = midLine ? `\n${cut}` : heading && words(next) ? blank : ''
  const opened = `${above}\n${lead}`
  return {
    changes: { from: fold.to, insert: opened + under },
    selection: EditorSelection.cursor(fold.to + opened.length),
    scrollIntoView: true,
    userEvent: 'input',
  }
}
const continueListsAt: StateCommand = ({ state, dispatch }) => {
  const ended = endEmptyTask(state)
  if (ended) {
    dispatch(state.update(ended))
    return true
  }
  return continueMarkup({
    state,
    dispatch: (made) => {
      const boxes: number[] = []
      made.newSelection.ranges.forEach((range, at) => {
        const before = state.selection.ranges[at]
        if (!before || !ORDERED_TASK.test(state.doc.lineAt(before.head).text)) return
        const line = made.newDoc.lineAt(range.head)
        if (FRESH_NUMBER.test(made.newDoc.sliceString(line.from, range.head))) boxes.push(range.head)
      })
      const apart = state.selection.ranges.flatMap((before) => {
        const line = state.doc.lineAt(before.head)
        if (!opensListUnderWords(state, line, before.head)) return []
        const quote = QUOTED_LEAD.exec(line.text)?.[0] ?? ''
        return [{ from: made.changes.mapPos(line.from, -1), insert: `${quote.trimEnd()}\n` }]
      })
      made.newSelection.ranges.forEach((range, at) => {
        const before = state.selection.ranges[at]
        if (!before?.empty) return
        const line = state.doc.lineAt(before.head)
        if (before.head !== line.to || !ITEM_LEAD.test(line.text)) return
        const left = apartFromWords(made.newDoc, range.head)
        if (!left) return
        const shown = made.newDoc.lineAt(range.head)
        apart.push({ from: shown.from, insert: left.above })
        if (left.below) apart.push({ from: shown.to + 1, insert: `${left.below.slice(1)}\n` })
      })
      if (!boxes.length && !apart.length) {
        dispatch(made)
        return
      }
      const boxed = ChangeSet.of([...boxes.map((at) => ({ from: at, insert: '[ ] ' })), ...apart], made.newDoc.length)
      dispatch(
        state.update({
          changes: made.changes.compose(boxed),
          selection: made.newSelection.map(boxed, 1),
          scrollIntoView: true,
          userEvent: 'input',
        }),
      )
    },
  })
}

const ORDINAL = /^((?:[ \t]*>)*)[ \t]*\d{1,9}(?=[.)](?:[ \t]|$))/
const LEAD = /^(?:[ \t]*>)*[ \t]*(?:(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$))*(?:\[[ xX]\] )?/
const BOX = /\[[xX]\] $/
const OPENS = /^(?:#|```|~~~|\$\$|[<|:]|\[[^\]]*\]:|[-*_=][-*_= \t]*$)|-->/
const BY_HAND = ['input.type', 'delete.backward', 'delete.forward']
interface Item {
  dot: number
  to: number
}
interface Run {
  next: number
  size: number
  to: number
}
const digitsAt = (doc: Text, dot: number): string => /\d*$/.exec(doc.sliceString(Math.max(0, dot - 9), dot))?.[0] ?? ''
const wordsAt = (doc: Text, dot: number): string => doc.sliceString(dot, doc.lineAt(dot).to)
function shapesIn(doc: Text, from: number, to: number): string {
  const lines = doc.sliceString(doc.lineAt(from).from, doc.lineAt(to).to).split('\n')
  const shapes = lines.map((line) => {
    const lead = LEAD.exec(line)?.[0] ?? ''
    const words = line.slice(lead.length).trim()
    return lead.replace(BOX, '[ ] ') + (OPENS.test(words) ? words : words && 'x')
  })
  return shapes.join('\n')
}
function treePast(state: EditorState, at: number): Tree | null {
  for (let to = at; ; to = Math.min(2 * to + 1000, state.doc.length)) {
    const tree = ensureSyntaxTree(state, to, PARSE_BUDGET)
    if (!tree || to >= state.doc.length || (tree.topNode.lastChild?.from ?? 0) > at) return tree
  }
}
function orderedIn(tree: Tree, from: number, to: number): Item[][] {
  const found: Item[][] = []
  tree.iterate({
    from,
    to,
    enter: ({ name, node }) => {
      if (name === 'Paragraph' || name === 'Task') return false
      if (name !== 'OrderedList') return true
      const marked = node.getChildren('ListItem').map((item) => ({ mark: item.getChild('ListMark'), to: item.to }))
      found.push(marked.flatMap(({ mark, to }) => (mark ? [{ dot: mark.to - 1, to }] : [])))
      return true
    },
  })
  return found
}
function shifted(doc: Text, item: Item, column: number, by: number): ChangeSpec[] {
  const changes: ChangeSpec[] = []
  for (let number = doc.lineAt(item.dot).number + 1; number <= doc.lineAt(item.to).number; number++) {
    const line = doc.line(number)
    const [pad = '', spaces = ''] = /^( *)[ \t]*(?=[^ \t])/.exec(line.text.slice(column)) ?? []
    const from = line.from + column
    if (by > 0 && pad) changes.push({ from: from + pad.length, insert: ' '.repeat(by) })
    if (by < 0 && spaces) changes.push({ from, to: from + Math.min(-by, spaces.length) })
  }
  return changes
}
function reshapes(made: Transaction): boolean {
  let [was, is] = ['', '']
  made.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    was += `${shapesIn(made.startState.doc, fromA, toA)}\n`
    is += `${shapesIn(made.newDoc, fromB, toB)}\n`
  })
  return was !== is
}
interface Lead {
  at: number
  space: string
  words: number
  item: boolean
}
const MARKED = /^([ \t]*)((?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$))?/
function leadIn(line: Line, marks: number): Lead | null {
  const at = quoteEnd(line.text, marks)
  if (at === null) return null
  const [lead = '', space = '', marker = ''] = MARKED.exec(line.text.slice(at)) ?? []
  return { at: line.from + at, space, words: columnOf(lead), item: marker !== '' }
}
const quotesOf = (line: Line): number => (/^(?:[ \t]*>)*/.exec(line.text)?.[0].split('>').length ?? 1) - 1
function carried(made: Transaction): ChangeSpec[] {
  const { startState, newDoc: doc, changes: edit } = made
  const old = startState.doc
  let [first, last] = [old.length, 0]
  edit.iterChangedRanges((from, to) => ([first, last] = [Math.min(first, from), Math.max(last, to)]))
  const kept = (line: Line): Line | null => {
    const [start, end] = [edit.mapPos(line.from, 1, MapMode.TrackDel), edit.mapPos(line.to, -1, MapMode.TrackDel)]
    return start === null || end === null ? null : doc.lineAt(start)
  }
  const leads = new Map<number, { was: Line; marks: number; lead: Lead; by: number; item: boolean }>()
  treePast(startState, last)?.iterate({
    from: old.lineAt(first).from,
    to: old.lineAt(last).to,
    enter: ({ name, node }) => {
      if (name !== 'ListItem') return
      const line = old.lineAt(node.from)
      const ahead = old.sliceString(line.from, node.from)
      if (/[^ \t>]/.test(ahead)) return
      const marks = ahead.split('>').length - 1
      const was = leadIn(line, marks)
      const now = kept(line)
      if (!was || now?.text === line.text) return
      const quotes = now ? Math.min(marks, quotesOf(now)) : marks
      const stays = now && leadIn(now, quotes)
      const gone = { ...was, words: columnOf(was.space), item: false }
      let lost: boolean | undefined
      let moved: number | undefined
      let inner: number | undefined
      for (let number = line.number + 1; number <= old.lineAt(node.to).number; number++) {
        const under = old.line(number)
        const before = leadIn(under, marks)
        if (!before?.space || !under.text.slice(before.at - under.from).trim()) continue
        const column = columnOf(before.space)
        const code = () => tooDeep(itemAbove(old, number, column), column)
        const here = kept(under)
        const together = !!here && Math.min(marks, quotesOf(here)) === quotes
        const is = together && stays ? stays : gone
        inner ??= code() ? was.words : column
        const lead = here && leadIn(here, together ? quotes : marks)
        if (!here || lead?.space !== before.space) continue
        if (!now && here.number - number !== moved) {
          moved = here.number - number
          const above = itemAbove(doc, here.number, column)
          lost = code() ? (above?.column ?? 0) < was.words : tooDeep(above, column)
        }
        if (lost === false) continue
        const outer = is.space === was.space ? leads.get(lead.at) : undefined
        leads.set(lead.at, {
          was: under,
          marks,
          lead,
          by: (outer?.by ?? 0) + is.words - (is.item ? was.words : inner),
          item: is.item && outer?.item !== false,
        })
      }
    },
  })
  return [...leads.values()]
    .filter(({ by }) => by)
    .map(({ was, marks, lead, by, item }) => ({
      from: lead.at,
      to: lead.at + lead.space.length,
      insert: movedLead(lead.space, by, heldTo(startState, was, marks), false, item),
    }))
}
function counted(made: Transaction): ChangeSpec[] {
  const { startState, newDoc: doc, changes: edit } = made
  const old = startState.doc
  let [first, last, from, to] = [old.length, 0, doc.length, 0]
  const touched = new Set<number>()
  edit.iterChangedRanges((fromA, toA, fromB, toB) => {
    ;[first, last] = [Math.min(first, fromA), Math.max(last, toA)]
    ;[from, to] = [Math.min(from, fromB), Math.max(to, toB)]
    for (let number = doc.lineAt(fromB).number; number <= doc.lineAt(toB).number; number++) touched.add(number)
  })

  const start = Math.max(1, doc.lineAt(from).number - 1)
  const top = writtenLine(startState, old.lineAt(first).number - 1, -1)?.from ?? 0
  const bottom = writtenLine(startState, old.lineAt(last).number + 1, 1)?.to ?? old.length
  const stayed = new Map<number, Run>()
  const moved = new Map<string, Run>()
  const before = treePast(startState, bottom)
  for (const items of before ? orderedIn(before, top, bottom) : []) {
    const run = { next: Number(digitsAt(old, items[0]?.dot ?? 0)), size: items.length, to: 0 }
    for (const item of items) {
      moved.set(wordsAt(old, item.dot), run)
      const at = edit.mapPos(item.dot, 1, MapMode.TrackAfter)
      if (at !== null) stayed.set(at, run)
      ;[from, to] = [Math.min(from, edit.mapPos(item.dot, -1)), Math.max(to, edit.mapPos(item.to, 1))]
    }
  }
  if (!moved.size) return []

  const runOf = (dot: number) => stayed.get(dot) ?? moved.get(wordsAt(doc, dot))
  const said = (dot: number, insert: string) => ({ from: dot - digitsAt(doc, dot).length, to: dot, insert })
  const firsts = new Map<number, ChangeSpec[]>()
  const open = new Set<Run>()
  let above = false
  for (let number = start; number <= doc.lineAt(to).number; number++) {
    const line = doc.line(number)
    if (touched.has(number)) open.clear()
    const [ordinal = '', holder = ''] = ORDINAL.exec(line.text) ?? []
    const dot = line.from + ordinal.length
    const run = ordinal ? runOf(dot) : undefined
    if (run && !open.has(run)) {
      const apart = !above && !doc.sliceString(dot + 1, line.to).trim()
      firsts.set(dot, apart ? [{ from: line.from, insert: `${holder}\n` }] : [])
      if (!touched.has(number)) open.add(run)
    }
    above = run !== undefined
  }
  const now = ensureSyntaxTree(made.state, doc.lineAt([...firsts.keys()].at(-1) ?? 0).to, PARSE_BUDGET)
  if (!now) return []
  const lost = new Map([...firsts].filter(([dot]) => now.resolveInner(dot, 1).name !== 'ListMark'))
  const begun = [...lost].flatMap(([dot, apart]) => [...apart, said(dot, '1')])
  const opened = made.state.changes(begun)
  const { state } = lost.size ? startState.update({ changes: edit.compose(opened), filter: false }) : made
  const end = opened.mapPos(to, 1)
  const after = treePast(state, end)
  if (!after) return []

  const back = opened.invertedDesc
  const changes: ChangeSpec[] = []
  for (const list of orderedIn(after, opened.mapPos(from, -1), end)) {
    const items = list.map((item) => ({ dot: back.mapPos(item.dot), to: back.mapPos(item.to) }))
    const opening = items[0]?.dot ?? 0
    const run =
      items.map(({ dot }) => stayed.get(dot)).find(Boolean) ?? items.map(({ dot }) => runOf(dot)).find(Boolean)
    const same = items.length === run?.size && items.every(({ dot }) => stayed.get(dot) === run)
    if (!run || (same && !lost.has(opening))) continue
    if (lost.has(opening) || digitsAt(doc, opening) === '1' || opening < run.to) run.next = 1
    for (const item of items) {
      const digits = digitsAt(doc, item.dot)
      const number = String(run.next++)
      const column = item.dot - digits.length - doc.lineAt(item.dot).from
      changes.push(...(lost.get(item.dot) ?? []))
      if (number !== digits) changes.push(said(item.dot, number))
      if (number.length !== digits.length) changes.push(...shifted(doc, item, column, number.length - digits.length))
      run.to = item.to
    }
  }
  return changes
}
function byHand(made: Transaction): boolean {
  const { doc } = made.startState
  let within = BY_HAND.some((event) => made.isUserEvent(event))
  made.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    if (inserted.lines > 1 || doc.lineAt(from).to < to) within = false
  })
  return within
}
export const listsNumbered = EditorState.transactionFilter.of((made) => {
  if (!made.docChanged || isExternal(made) || byHand(made) || !reshapes(made)) return made
  const leads = made.state.changes(carried(made))
  const moved = leads.empty ? made : made.startState.update({ changes: made.changes.compose(leads), filter: false })
  const numbers = counted(moved)
  if (leads.empty && !numbers.length) return made
  return [made, { changes: leads, sequential: true }, { changes: numbers, sequential: true }]
})
