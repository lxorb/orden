import { type ChangeSpec, EditorSelection, type EditorState, type StateCommand } from '@codemirror/state'
import type { SyntaxNodeRef } from '@lezer/common'
import { HIGHLIGHT_COLOURS, type HighlightColour, highlightTone, writeHighlight } from '@orden/markdown/highlights'
import { headingMark, leadOf } from '@orden/markdown/lead'
import { blockIdOf, ownLine } from '@orden/markdown/links'
import { inVerbatimBlock, takesWords, verbatimLines } from './code'
import { inside, openingEnd, spansLines } from './commands'
import { linesIn, nodeAt, nodesAt, type Span, treeTo } from './nodes'

interface Mark {
  opening: string
  opens: readonly string[]
  close: string
  eachLine: boolean
}
interface Carried {
  open: Span
  close: Span
}
const RUNS: Readonly<Record<string, { node: string; marks: readonly string[] }>> = {
  '**': { node: 'StrongEmphasis', marks: ['**', '__'] },
  '*': { node: 'Emphasis', marks: ['*', '_'] },
  '~~': { node: 'Strikethrough', marks: ['~~'] },
  '`': { node: 'InlineCode', marks: ['`'] },
  '==': { node: 'Highlight', marks: ['=='] },
}
const HIGHLIGHT = '=='
const COLOURED = HIGHLIGHT_COLOURS.flatMap(({ emoji }) =>
  emoji === null ? [] : [`${HIGHLIGHT}${emoji} `, HIGHLIGHT + emoji],
)
const highlightMark = (colour: HighlightColour): Mark => ({
  opening: HIGHLIGHT + writeHighlight('', colour),
  opens: [...COLOURED, HIGHLIGHT],
  close: HIGHLIGHT,
  eachLine: true,
})
function between(state: EditorState, { opens }: Mark, from: number, close: Span): Carried | null {
  const words = state.sliceDoc(from, close.from)
  const opening = opens.find((one) => words.startsWith(one))
  return opening === undefined ? null : { open: { from, to: from + opening.length }, close }
}
const fill = (runs: readonly Carried[], from: number, to: number): boolean =>
  runs[0]?.open.from === from && runs.at(-1)?.close.to === to
function endsOf(
  state: EditorState,
  { from, to }: Span,
  mark: Mark,
  across: boolean,
): Record<'outer' | 'either', Carried[]> {
  const { opens, close } = mark
  const words = state.sliceDoc(from, to)
  const before = state.sliceDoc(state.doc.lineAt(from).from, from)
  const after = state.sliceDoc(to, state.doc.lineAt(to).to)
  const stands = (text: string, stars: RegExp) => close !== '*' || (stars.exec(text)?.[0].length ?? 0) % 2 === 1
  const ahead = stands(before, /\*+$/u) ? opens.find((one) => before.endsWith(one)) : undefined
  const least = opens.at(-1) ?? ''
  const opened = words.startsWith(least) && stands(words, /^\*+/u)
  const closed =
    words.length >= (opened ? least.length : 0) + close.length &&
    words.endsWith(close) &&
    (!across || stands(words, /\*+$/u))
  const outside =
    after.startsWith(close) && (!across || stands(after, /^\*+/u)) ? { from: to, to: to + close.length } : null
  const within = closed ? { from: to - close.length, to } : null
  const start = ahead === undefined ? null : from - ahead.length
  const pair = (open: number | null, end: Span | null, sure = true): Carried[] => {
    const one = open === null || end === null ? null : between(state, mark, open, end)
    if (!one) return []
    const runs = runsIn(state, { from: one.open.from, to: one.close.to }, mark)
    if (fill(runs, one.open.from, one.close.to)) return runs.length > 1 ? runs : [one]
    return sure ? [one] : []
  }
  const whole = runsIn(state, { from, to }, mark)
  return {
    outer: pair(start, outside),
    either: fill(whole, from, to) ? whole : pair(opened ? from : start, within ?? outside, across || opened === closed),
  }
}
function runAt(state: EditorState, at: number, mark: Mark): Carried | null {
  for (const node of nodesAt(state, at)) {
    const run = runOf(state, node, mark)
    if (run && at >= node.from + mark.close.length && at <= run.close.from) return run
  }
  return null
}
function runOf(state: EditorState, { name, from, to }: SyntaxNodeRef, mark: Mark): Carried | null {
  const kind = RUNS[mark.close]
  if (name !== kind?.node) return null
  const size = mark.close.length
  const opens = state.sliceDoc(from, from + size)
  const inner = state.sliceDoc(from + size, to - size)
  if (state.sliceDoc(to - size, to) !== opens || !kind.marks.includes(opens)) return null
  if (kind.node === 'InlineCode' && (inner.startsWith('`') || inner.endsWith('`'))) return null
  const close = { from: to - size, to }
  return between(state, mark, from, close) ?? { open: { from, to: from + size }, close }
}
function runsIn(state: EditorState, { from, to }: Span, mark: Mark): Carried[] {
  const found: Carried[] = []
  treeTo(state, to).iterate({
    from,
    to,
    enter: (node) => {
      const run = node.from >= from && node.to <= to ? runOf(state, node, mark) : null
      if (run) found.push(run)
      return run === null
    },
  })
  return found
}
const SPACE = /^\s?$/u
const PUNCTUATION = /^[\p{P}\p{S}]$/u
function plainIn(state: EditorState, { open, close }: Carried, at: number): boolean {
  const node = nodeAt(state, at, 1)
  return node.from === open.from && node.to === close.to
}
function flanks(state: EditorState, at: number, closing: boolean): boolean {
  const within = state.doc.sliceString(closing ? at - 1 : at, closing ? at : at + 1)
  const outside = state.doc.sliceString(closing ? at : at - 1, closing ? at + 1 : at)
  if (SPACE.test(within)) return false
  return !PUNCTUATION.test(within) || SPACE.test(outside) || PUNCTUATION.test(outside)
}
function splitPoints(state: EditorState, run: Carried, picked: Span): { close: number | null; open: number | null } {
  const doc = state.doc
  const words = { from: run.open.to, to: run.close.from }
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
function blocksApart(text: string): boolean {
  const lines = text.split('\n').map((line) => {
    const { quotes, indent, marker } = leadOf(line)
    const words = line.slice(indent)
    return { quotes, headed: headingMark(words) !== '', opens: marker !== '' || words === '' }
  })
  return lines.some(({ quotes, headed, opens }, at) => {
    const above = lines[at - 1]
    return above !== undefined && (opens || headed || above.headed || quotes !== above.quotes)
  })
}
function partsOf(state: EditorState, { from, to }: Span): Span[] {
  const verbatim = verbatimLines(state, from, to)
  const written = state.doc.sliceString(state.doc.lineAt(from).from, to)
  if (!verbatim.size && !blocksApart(written)) return [{ from, to }]
  const parts: Span[] = []
  for (const line of linesIn(state, [{ from, to }])) {
    if (verbatim.has(line.number) || inVerbatimBlock(state, line) || ownLine(line.text)) continue
    const id = blockIdOf(line.text)
    const said = id ? line.text.trimEnd().slice(0, -id.length - 1) : line.text
    const start = Math.max(from, line.from + openingEnd(line.text))
    const end = Math.min(to, line.from + said.trimEnd().length)
    if (end > start) parts.push({ from: start, to: end })
  }
  return parts
}
const around = ({ from, to }: Span, { opening, close }: Mark): ChangeSpec[] => [
  { from, insert: opening },
  { from: to, insert: close },
]
function marking(mark: Mark, adding = false): StateCommand {
  return ({ state, dispatch }) => {
    const across = mark.eachLine && state.selection.ranges.some((range) => spansLines(state, range))
    const isSame = ({ open }: Carried) =>
      mark.opens.length === 1 || state.sliceDoc(open.from, open.to).trimEnd() === mark.opening.trimEnd()
    const update = state.changeByRange((range) => {
      const held = inside(state, range.from, range.to)
      if (!across && !adding && !takesWords(state, held.from, held.to)) return { range }
      const chosen = (changes: ChangeSpec[], from = held.from, to = held.to) => {
        const set = state.changes(changes)
        const [start, end] = [set.mapPos(from, 1), set.mapPos(to, -1)]
        return {
          changes: set,
          range: range.head < range.anchor ? EditorSelection.range(end, start) : EditorSelection.range(start, end),
        }
      }
      const parts = across ? partsOf(state, held) : [held]
      const found = parts.map((part) => (adding ? [] : endsOf(state, part, mark, across)[across ? 'either' : 'outer']))
      if (!across && !adding && !found[0]?.length) {
        const run = runAt(state, held.from, mark)
        const caret = held.from === held.to
        if (run && caret && held.from === run.close.from) return { range: EditorSelection.cursor(run.close.to) }
        if (run && !caret && held.from >= run.open.to && held.to <= run.close.from) {
          const { close, open } = splitPoints(state, run, held)
          return chosen([
            close === null ? run.open : { from: close, insert: state.sliceDoc(run.close.from, run.close.to) },
            ...(isSame(run) ? [] : around(held, mark)),
            open === null ? run.close : { from: open, insert: state.sliceDoc(run.open.from, run.open.to) },
          ])
        }
        found[0] = caret ? (run ? [run] : []) : endsOf(state, held, mark, across).either
      }
      if (held.from === held.to && found[0]?.length === 0) {
        return {
          changes: { from: held.from, insert: mark.opening + mark.close },
          range: EditorSelection.cursor(held.from + mark.opening.length),
        }
      }
      const apart = (run: Carried, next?: Carried) => next && state.sliceDoc(run.close.to, next.open.from).trim() !== ''
      const off = found.every(
        (runs) => runs.length && runs.every((one, at) => isSame(one) && !apart(one, runs[at + 1])),
      )
      const changes = parts.flatMap((part, at): ChangeSpec[] => {
        const runs = found[at] ?? []
        const [first] = runs
        if (!first) return around(part, mark)
        const marks = runs.flatMap(({ open, close }) => [open, close])
        if (off) return marks
        return [...(isSame(first) ? [] : [{ ...first.open, insert: mark.opening }]), ...marks.slice(1, -1)]
      })
      const start = Math.max(held.from, found[0]?.[0]?.open.to ?? 0)
      return chosen(changes, start, Math.max(start, Math.min(held.to, found.at(-1)?.at(-1)?.close.from ?? held.to)))
    })
    dispatch(state.update(update, { scrollIntoView: true, userEvent: adding ? 'input.type' : 'input' }))
    return true
  }
}
export const toggleWrap = (before: string, after = before): StateCommand =>
  marking({ opening: before, opens: [before], close: after, eachLine: before === after })
export const toggleHighlight = (colour: HighlightColour): StateCommand => marking(highlightMark(colour))
let sticky: HighlightColour = highlightTone(null)
export function setHighlightColour(colour: HighlightColour) {
  sticky = colour
}
export const highlightSelection: StateCommand = (target) => toggleHighlight(sticky)(target)
export const addMark = (mark: string): StateCommand =>
  marking({ opening: mark, opens: [mark], close: mark, eachLine: true }, true)
export const insertComment = toggleWrap('<!-- ', ' -->')
