import { Annotation, type ChangeSet, type ChangeSpec, EditorState, type Transaction } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { enclosingNamed, nodeAt, type Span, treeTo } from '../nodes'
import { noReveal, overlaps } from '../live-preview/reveal'
import { tableLead, type TableModel, unled } from './model'

export interface CellAddress {
  row: number
  column: number
}
export type Side = 'above' | 'below'
export type Step = CellAddress | Side
const tableSpan = (state: EditorState, from: number, to: number): Span => ({
  from: state.doc.lineAt(from).from,
  to: state.doc.lineAt(to).to,
})
export const standsAlone = (state: EditorState, from: number): boolean => state.doc.lineAt(from).from === from
export type Place = 'lines' | 'box'
export function placeOf(state: EditorState, from: number): Place | null {
  const line = state.doc.lineAt(from)
  const lead = state.doc.sliceString(line.from, from)
  if (tableLead(lead) !== lead) return null
  return lead.includes('>') ? 'box' : 'lines'
}
export function selectedOver(state: EditorState, span: Span): boolean {
  if (state.facet(noReveal)) return false
  return !state.selection.ranges.some((range) => range.from >= span.from && range.to <= span.to)
}
export function renderedTables(state: EditorState, to = state.doc.length): Span[] {
  const spans: Span[] = []
  treeTo(state, to).iterate({
    to,
    enter: (node) => {
      if (node.name !== 'Table') return true
      if (!placeOf(state, node.from)) return false
      const span = tableSpan(state, node.from, node.to)
      if (!overlaps(state, span.from, span.to) || selectedOver(state, span)) spans.push(span)
      return false
    },
  })
  return spans
}
export function tableAt(state: EditorState, pos: number): Span | null {
  const node = enclosingNamed(nodeAt(state, pos, -1), 'Table')
  return node && tableSpan(state, node.from, node.to)
}
export function tableCrossed(state: EditorState, from: number, to: number): Span | null {
  const low = Math.min(from, to)
  const high = Math.max(from, to)
  return (
    renderedTables(state, high).find(
      (span) => (span.from > low && span.from <= high) || (span.to >= low && span.to < high),
    ) ?? null
  )
}
export interface LineBeside {
  from: number
  to: number
  made: boolean
  changes: ChangeSpec
}
export function lineBeside(state: EditorState, span: Span, side: Side): LineBeside {
  const { doc } = state
  if (side === 'below') {
    if (span.to < doc.length) {
      const line = doc.lineAt(span.to + 1)
      return { from: line.from, to: line.to, made: false, changes: [] }
    }
    return {
      from: span.to + 2,
      to: span.to + 2,
      made: true,
      changes: { from: span.to, insert: '\n\n' },
    }
  }
  if (span.from > 0) {
    const line = doc.lineAt(span.from - 1)
    return { from: line.from, to: line.to, made: false, changes: [] }
  }
  return { from: 0, to: 0, made: true, changes: { from: 0, insert: '\n' } }
}
export const firstCell: CellAddress = { row: -1, column: 0 }
export const lastCell = (model: TableModel): CellAddress => ({
  row: model.rows.length - 1,
  column: model.header.length - 1,
})
export function cellAfter(model: TableModel, at: CellAddress): Step {
  if (at.column + 1 < model.header.length) return { row: at.row, column: at.column + 1 }
  if (at.row + 1 < model.rows.length) return { row: at.row + 1, column: 0 }
  return 'below'
}
export function cellBefore(model: TableModel, at: CellAddress): Step {
  if (at.column > 0) return { row: at.row, column: at.column - 1 }
  if (at.row > -1) return { row: at.row - 1, column: model.header.length - 1 }
  return 'above'
}
export const cellBelow = (model: TableModel, at: CellAddress): CellAddress | 'below' =>
  at.row + 1 < model.rows.length ? { row: at.row + 1, column: at.column } : 'below'
export function cellAbove(at: CellAddress): CellAddress | 'above' {
  return at.row > -1 ? { row: at.row - 1, column: at.column } : 'above'
}
export const tableWrite = Annotation.define<boolean>()
let writing = 0
const collecting = new WeakMap<EditorView, ChangeSet[]>()
export function changesDuring(view: EditorView, run: () => unknown): ChangeSet[] {
  const made: ChangeSet[] = []
  collecting.set(view, made)
  try {
    run()
  } finally {
    collecting.delete(view)
  }
  return made
}
export function noteChanges(view: EditorView, changes: ChangeSet) {
  collecting.get(view)?.push(changes)
}
export function writingTable<T>(run: () => T): T {
  writing++
  try {
    return run()
  } finally {
    writing--
  }
}
export const tableWrites = EditorState.transactionExtender.of(() =>
  writing ? { annotations: tableWrite.of(true) } : null,
)
export const taken = (made: Transaction): boolean => !!made.selection && !writing && !made.annotation(tableWrite)
const OWN_EDITS = ['input', 'delete', 'move']
const pipeless = (text: string): boolean => {
  const words = unled(text)
  return words.trim() !== '' && !/(^|[^\\])\|/.test(words)
}
function tablesBeside(made: Transaction): Span[] {
  const { startState } = made
  const { doc } = startState
  const found = new Map<number, Span>()
  const edited = new Set<number>()
  made.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const line = doc.lineAt(fromA)
    const from = doc.line(Math.max(1, line.number - 2)).from
    const to = doc.line(Math.min(doc.lines, doc.lineAt(toA).number + 2)).to
    const said = inserted.toString()
    const inLine = toA <= line.to && inserted.lines === 1 && line.text.trim() !== ''
    if (inLine && doc.sliceString(line.from, fromA).includes('|')) return
    let [top, bottom] = inLine ? [line, line] : [doc.lineAt(from), doc.lineAt(to)]
    while (top.from > 0 && top.text.trim()) top = doc.lineAt(top.from - 1)
    while (bottom.to < doc.length && bottom.text.trim()) bottom = doc.lineAt(bottom.to + 1)
    if (!doc.sliceString(top.from, bottom.to).includes('|')) return
    treeTo(startState, to).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== 'Table') return true
        const span = { from: node.from, to: node.to }
        found.set(span.from, span)
        const within = fromA < span.to && toA > span.from
        const typedAtStart = fromA === toA && fromA === span.from && !said.endsWith('\n')
        const typedAtEnd = fromA === toA && fromA === span.to && !said.startsWith('\n')
        if (within || typedAtStart || typedAtEnd) edited.add(span.from)
        return false
      },
    })
  })
  return [...found.values()].filter((span) => !edited.has(span.from))
}
function partings(made: Transaction, span: Span): ChangeSpec[] {
  const before = made.startState
  const after = made.state
  const { doc } = after
  const from = made.changes.mapPos(span.from, 1)
  const to = made.changes.mapPos(span.to, -1)
  if (doc.sliceString(from, to) !== before.doc.sliceString(span.from, span.to)) return []
  const table = enclosingNamed(nodeAt(after, from, 1), 'Table')
  const kept = table?.from === from ? table : null
  const parted: ChangeSpec[] = []
  const first = doc.lineAt(from)
  const lead = tableLead(first.text)
  const blank = `\n${lead.trimEnd()}`
  if (first.from < from) {
    if (pipeless(doc.sliceString(first.from, from))) parted.push({ from, insert: `${blank}\n${lead}` })
  } else if (from > 0 && !kept && doc.lineAt(from - 1).text.trim()) parted.push({ from, insert: '\n' })
  const last = doc.lineAt(to)
  if (last.to > to) {
    if (pipeless(doc.sliceString(to, last.to))) parted.push({ from: to, insert: `${blank}\n${lead}` })
  } else if (to < doc.length) {
    const next = doc.lineAt(to + 1)
    if (pipeless(next.text) && (!kept || kept.to >= next.to)) parted.push({ from: to, insert: blank })
  }
  return parted
}
export const tablesKeptApart = EditorState.transactionFilter.of((made) => {
  if (!made.docChanged || made.annotation(tableWrite)) return made
  if (!OWN_EDITS.some((event) => made.isUserEvent(event))) return made
  const beside = tablesBeside(made)
  if (!beside.length) return made
  const changes = beside.flatMap((span) => partings(made, span))
  return changes.length ? [made, { changes, sequential: true }] : made
})
