import {
  codeFolding,
  ensureSyntaxTree,
  foldable,
  foldedRanges,
  foldEffect,
  syntaxTree,
  unfoldEffect,
} from '@codemirror/language'
import {
  EditorSelection,
  EditorState,
  type Extension,
  type Line,
  MapMode,
  Prec,
  type StateCommand,
  StateEffect,
  StateField,
  type Text,
  Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import {
  type Command,
  Decoration,
  type DecorationSet,
  Direction,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view'
import { calloutHead } from '@orden/markdown/callouts'
import { CHEVRON } from '@orden/markdown/icons'
import { isHeading } from '@orden/markdown/lead'
import { foldAfterCaret } from './commands'
import { element } from './element'
import { isExternal } from './external'
import {
  foldMovement,
  type FoldRange,
  openFolds,
  shutFolds,
  shuttingAt,
  shuttingChanged,
  stopShutting,
} from './fold-motion'
import { iconElement } from './icon'
import { OrdenWidget } from './live-preview/widget'
import { foldAt, isRead } from './nodes'
import { topLine } from './scroll'

export type FoldLines = readonly [head: number, last: number]
const COULD_FOLD = /^(?:[ \t]*(?:#{1,6}[ \t]|>|[-*+][ \t]|\d+[.)][ \t]|```|~~~)|(?: {2}|\t)[ \t]*\S)/
const foldOpenedBy = (state: EditorState, line: Line): FoldRange | null =>
  COULD_FOLD.test(line.text) ? foldAt(state, line) : null
function foldedAtLine(state: EditorState, line: Line): FoldRange | null {
  let found: FoldRange | null = null
  foldedRanges(state).between(line.from, line.to, (from, to) => {
    if (from >= line.from && from <= line.to && !found) found = { from, to }
  })
  return found
}
function enclosingFold(state: EditorState, pos: number): FoldRange | null {
  const start = state.doc.lineAt(pos)
  for (let number = start.number; number >= 1; number--) {
    const range = foldOpenedBy(state, state.doc.line(number))
    if (range && range.to >= pos) return range
  }
  return null
}
function caretFor(state: EditorState, ranges: readonly FoldRange[]): TransactionSpec {
  const head = state.selection.main.head
  let holder: FoldRange | null = null
  for (const range of ranges) {
    if (head <= range.from || head >= range.to) continue
    if (!holder || range.from > holder.from) holder = range
  }
  return holder ? { selection: { anchor: holder.from } } : {}
}
export const unfoldAtCaret: StateCommand = (target) => {
  const { state } = target
  const line = state.doc.lineAt(state.selection.main.head)
  if (target instanceof EditorView && shuttingAt(state, line.from, line.to)) {
    stopShutting(target)
    return true
  }
  const open = foldedAtLine(state, line)
  if (!open) return false
  openFolds(target, [open])
  return true
}
export const foldAtCaret: StateCommand = (target) => {
  const { state } = target
  const line = state.doc.lineAt(state.selection.main.head)
  if (foldedAtLine(state, line) || shuttingAt(state, line.from, line.to)) return false
  const range = enclosingFold(state, state.selection.main.head)
  if (!range) return false
  shutFolds(target, [range], caretFor(state, [range]))
  return true
}
export const toggleFold: StateCommand = (target) => unfoldAtCaret(target) || foldAtCaret(target)
export const foldHeadings: StateCommand = (target) => {
  const { state } = target
  const ranges: FoldRange[] = []
  for (let number = 1; number <= state.doc.lines; number++) {
    const line = state.doc.line(number)
    if (!isHeading(line.text)) continue
    const range = foldAt(state, line)
    if (!range) continue
    ranges.push(range)
    number = state.doc.lineAt(range.to).number
  }
  if (!ranges.length) return false
  shutFolds(target, ranges, caretFor(state, ranges))
  return true
}
interface Block extends FoldRange {
  depth: number
  folded: boolean
  hidden: boolean
}
function foldableBlocks(state: EditorState): Block[] {
  const shut: FoldRange[] = []
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    shut.push({ from, to })
  })
  const blocks: Block[] = []
  const holding: FoldRange[] = []
  const shutFrom = new Set(shut.map((one) => one.from))
  let before = 0
  let reach = -1
  for (let number = 1; number <= state.doc.lines; number++) {
    const range = foldOpenedBy(state, state.doc.line(number))
    if (!range) continue
    while (holding.length && (holding.at(-1)?.to ?? 0) < range.to) holding.pop()
    for (let next = shut[before]; next && next.from < range.from; next = shut[++before])
      reach = Math.max(reach, next.to)
    blocks.push({
      ...range,
      depth: holding.length,
      folded: shutFrom.has(range.from),
      hidden: reach >= range.to,
    })
    holding.push(range)
  }
  return blocks
}
export const foldMore: StateCommand = (target) => {
  const { state } = target
  const open = foldableBlocks(state).filter((one) => !one.folded && !one.hidden)
  if (!open.length) return false
  const deepest = open.reduce((most, one) => Math.max(most, one.depth), 0)
  const ranges = open.filter((one) => one.depth === deepest)
  shutFolds(target, ranges, caretFor(state, ranges))
  return true
}
export const foldLess: StateCommand = (target) => {
  const shut = foldableBlocks(target.state).filter((one) => one.folded && !one.hidden)
  if (!shut.length) return false
  const shallowest = shut.reduce((least, one) => Math.min(least, one.depth), Number.MAX_SAFE_INTEGER)
  openFolds(
    target,
    shut.filter((one) => one.depth === shallowest),
  )
  return true
}
export const unfoldEverything: StateCommand = (target) => {
  const open: FoldRange[] = []
  foldedRanges(target.state).between(0, target.state.doc.length, (from, to) => {
    open.push({ from, to })
  })
  if (!open.length) return false
  openFolds(target, open, [shutThrough.of(Infinity)])
  return true
}
export const cycleAllFolds: StateCommand = (target) => unfoldEverything(target) || foldHeadings(target)
export function foldLines(state: EditorState): FoldLines[] {
  const out: FoldLines[] = []
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    out.push([state.doc.lineAt(from).number, state.doc.lineAt(to).number])
  })
  return out.sort((one, other) => one[0] - other[0] || one[1] - other[1])
}
function foldsFor(state: EditorState, lines: readonly FoldLines[]): FoldRange[] {
  const out: FoldRange[] = []
  for (const [head, last] of lines) {
    if (head < 1 || last <= head || last > state.doc.lines) continue
    out.push({ from: state.doc.line(head).to, to: state.doc.line(last).to })
  }
  return out.sort((one, other) => one.from - other.from || one.to - other.to)
}
function shutMarkers(state: EditorState): number[] {
  const out: number[] = []
  let at = 0
  for (const text of state.doc.iterLines()) {
    const from = at
    at += text.length + 1
    if (calloutHead(text)?.callout.folded) out.push(from)
  }
  return out
}
function holds(doc: Text, marker: number, pos: number): boolean {
  const title = doc.lineAt(marker)
  let last = title
  while (last.to < pos && last.text.trim() && last.number < doc.lines) last = doc.line(last.number + 1)
  return pos > title.to && pos <= last.to && last.text.trim() !== ''
}
const shutThrough = StateEffect.define<number>()
const waiting = StateField.define<readonly number[]>({
  create: shutMarkers,
  update(value, made) {
    if (!value.length) return value
    for (const effect of made.effects) if (effect.is(shutThrough)) return value.slice(effect.value)
    const moved = value.flatMap((at) => made.changes.mapPos(at, 1, MapMode.TrackAfter) ?? [])
    const { doc } = made.state
    const placed = made.selection ? made.newSelection.ranges.map(({ head }) => head) : []
    if (!isExternal(made)) made.changes.iterChangedRanges((_fromA, _toA, _fromB, toB) => placed.push(toB))
    const pressed = made.effects.flatMap((one) =>
      one.is(foldEffect) || one.is(unfoldEffect) ? [doc.lineAt(one.value.from).number] : [],
    )
    if (!placed.length && !pressed.length) return moved
    return moved.filter((at) => !pressed.includes(doc.lineAt(at).number) && !placed.some((pos) => holds(doc, at, pos)))
  },
})
function shutWhereRead(state: EditorState): { count: number; ranges: FoldRange[] } {
  const ranges: FoldRange[] = []
  let count = 0
  let past = 0
  for (const at of state.field(waiting)) {
    const line = state.doc.lineAt(at)
    if (!isRead(state, line.to)) break
    count++
    if (at < past || !calloutHead(line.text)?.callout.folded) continue
    const range = foldAt(state, line)
    if (!range) continue
    ranges.push(range)
    past = state.doc.lineAt(range.to).to + 1
  }
  return { count, ranges }
}
const shutAsRead = EditorView.updateListener.of(({ view }) => {
  if (!shutWhereRead(view.state).count) return
  queueMicrotask(() => {
    const { count, ranges } = shutWhereRead(view.state)
    if (!count) return
    const { head } = view.state.selection.main
    const apart = ranges.filter(({ from, to }) => head <= from || head > to)
    const top = topLine(view)
    const held = apart.some(({ from }) => from < top) ? [view.scrollSnapshot()] : []
    view.dispatch({ effects: [shutThrough.of(count), ...apart.map((range) => foldEffect.of(range)), ...held] })
  })
})
const READ_BEFORE_DRAWN = 25
export function withFolds(given: EditorState, lines: readonly FoldLines[]): EditorState {
  let state = given
  if (state.field(waiting).length) {
    ensureSyntaxTree(state, state.doc.length, READ_BEFORE_DRAWN)
    state = state.update({}).state
  }
  const { count, ranges } = shutWhereRead(state)
  const all = [...foldsFor(state, lines), ...ranges].sort((one, other) => one.from - other.from || one.to - other.to)
  if (!count && !all.length) return state
  return state.update({
    effects: [shutThrough.of(count), ...all.map((range) => foldEffect.of(range))],
    selection: state.selection,
  }).state
}
export function sameFolds(one: readonly FoldLines[] | undefined, other: readonly FoldLines[] | undefined): boolean {
  const first = one ?? []
  const second = other ?? []
  if (first.length !== second.length) return false
  for (let at = 0; at < first.length; at++) {
    const mine = first[at]
    const theirs = second[at]
    if (!mine || !theirs) return false
    if (mine[0] !== theirs[0] || mine[1] !== theirs[1]) return false
  }
  return true
}
export const foldsChanged = (update: ViewUpdate): boolean =>
  foldedRanges(update.startState) !== foldedRanges(update.state)
class FoldWidget extends OrdenWidget {
  override readonly pressedThrough = true
  constructor(private readonly folded: boolean) {
    super(folded)
  }
  override updateDOM(dom: HTMLElement) {
    const hinge = dom.firstElementChild
    if (!(hinge instanceof HTMLElement)) return false
    hinge.dataset.folded = String(this.folded)
    hinge.setAttribute('aria-label', this.folded ? 'Unfold' : 'Fold')
    return true
  }
  toDOM(view: EditorView) {
    const hinge = element('button', 'orden-fold-hinge', { type: 'button', tabindex: -1 }, iconElement(CHEVRON))
    const slot = element('span', 'orden-fold', { contenteditable: 'false' }, hinge)
    this.updateDOM(slot)
    hinge.addEventListener('mousedown', (event) => {
      event.preventDefault()
      const pos = view.posAtDOM(hinge)
      const line = view.state.doc.lineAt(pos)
      if (shuttingAt(view.state, line.from, line.to)) {
        stopShutting(view)
        return
      }
      const open = foldedAtLine(view.state, line)
      if (open) openFolds(view, [open])
      else {
        const range = foldAt(view.state, line)
        if (range) shutFolds(view, [range], caretFor(view.state, [range]))
      }
    })
    return slot
  }
}
function placeholder(view: EditorView, onclick: (event: Event) => void): HTMLElement {
  const more = element('span', 'orden-folded', { 'aria-label': 'Unfold' }, '⋯')
  more.addEventListener('click', (event) => {
    const line = view.state.doc.lineAt(view.posAtDOM(more))
    const open = foldedAtLine(view.state, line)
    if (open) openFolds(view, [open])
    else onclick(event)
  })
  return more
}
const hinges = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = build(view)
    }
    update(update: ViewUpdate) {
      const read = syntaxTree(update.startState) !== syntaxTree(update.state)
      if (read || update.docChanged || update.viewportChanged || foldsChanged(update) || shuttingChanged(update)) {
        this.decorations = build(update.view)
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
)
function build(view: EditorView): DecorationSet {
  const marks = []
  const { state } = view
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = state.doc.lineAt(pos)
      const folded = !!foldedAtLine(state, line) || shuttingAt(state, line.from, line.to)
      if (folded || (COULD_FOLD.test(line.text) && foldable(state, line.from, line.to)))
        marks.push(Decoration.widget({ widget: new FoldWidget(folded), side: -1 }).range(line.from))
      if (line.to >= state.doc.length) break
      pos = line.to + 1
    }
  }
  return Decoration.set(marks, true)
}
function shutAfter({ startState, effects }: Transaction): FoldRange[] {
  const open = effects.flatMap((effect) => (effect.is(unfoldEffect) ? [effect.value] : []))
  const shut = effects.flatMap((effect) => (effect.is(foldEffect) ? [effect.value] : []))
  foldedRanges(startState).between(0, startState.doc.length, (from, to) => {
    if (!open.some((one) => one.from === from && one.to === to)) shut.push({ from, to })
  })
  return shut
}
const caretInSight = [
  EditorState.transactionFilter.of((made) => {
    if (made.docChanged || !(made.selection || made.effects.some((effect) => effect.is(foldEffect)))) return made
    const shut = shutAfter(made)
    const { ranges, mainIndex } = made.newSelection
    const seen = ranges.map((range) => {
      const { head } = range
      const from = shut.reduce((least, one) => (one.to === head ? Math.min(least, one.from) : least), head)
      return !range.empty || from === head ? range : EditorSelection.cursor(from)
    })
    if (seen.every((range, at) => range === ranges[at])) return made
    return [made, { selection: EditorSelection.create(seen, mainIndex) }]
  }),
  EditorState.transactionExtender.of((made) => {
    if (!made.docChanged || isExternal(made)) return null
    const { head } = made.newSelection.main
    const effects = shutAfter(made)
      .map(({ from, to }) => ({ from: made.changes.mapPos(from, 1), to: made.changes.mapPos(to, -1) }))
      .filter(({ from, to }) => from < to && to === head)
      .map((range) => unfoldEffect.of(range))
    return effects.length ? { effects } : null
  }),
  keymap.of(
    [Direction.LTR, Direction.RTL].flatMap((toward) => {
      const arrow = toward === Direction.LTR ? 'ArrowRight' : 'ArrowLeft'
      return [
        { key: arrow, run: onwards(toward, ({ from }) => from + 1) },
        {
          key: `Ctrl-${arrow}`,
          mac: `Alt-${arrow}`,
          run: onwards(toward, ({ from, to }, { doc }) => (to < doc.length ? to + 1 : from)),
        },
      ]
    }),
  ),
]
function onwards(toward: Direction, past: (fold: FoldRange, state: EditorState) => number): Command {
  return (view) => {
    const fold = foldAfterCaret(view.state)
    if (!fold || view.textDirectionAt(fold.from) !== toward) return false
    view.dispatch({ selection: { anchor: past(fold, view.state) }, scrollIntoView: true, userEvent: 'select' })
    return true
  }
}
const OVERWRITES = ['input.type', 'input.paste', 'delete.selection', 'delete.forward', 'delete.backward']
const hiddenKept = EditorState.transactionFilter.of((made) => {
  const overwrites = OVERWRITES.some((event) => made.isUserEvent(event))
  if (!overwrites && !made.isUserEvent('input')) return made
  const { doc } = made.startState
  const folds = shutAfter(made)
  const kept: FoldRange[] = []
  const changes: { from: number; to: number; insert: Text }[] = []
  made.changes.iterChanges((from, to, _fromB, _toB, insert) => {
    const takes = overwrites || !insert.toString().trim()
    const hidden = folds.find(
      (one) => takes && from <= one.from && from >= doc.lineAt(one.from).from && (to === one.to || to === one.to + 1),
    )
    if (hidden) kept.push(hidden)
    changes.push({ from, to: hidden?.from ?? to, insert })
  })
  if (!kept.length) return made
  const set = made.startState.changes(changes)
  const carets = changes.map(({ from, insert }) => EditorSelection.cursor(set.mapPos(from, -1) + insert.length))
  return {
    changes: set,
    selection: EditorSelection.create(carets),
    effects: kept.map(({ from, to }) => unfoldEffect.of({ from: set.mapPos(from, 1), to: set.mapPos(to, -1) })),
    scrollIntoView: true,
    userEvent: made.annotation(Transaction.userEvent) ?? 'input',
  }
})
export const folding = (): Extension => [
  codeFolding({ placeholderDOM: placeholder }),
  Prec.high(caretInSight),
  hiddenKept,
  hinges,
  waiting,
  shutAsRead,
  foldMovement(),
]
