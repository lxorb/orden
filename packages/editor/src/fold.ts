import {
  EditorSelection,
  EditorState,
  type Extension,
  type Line,
  Prec,
  type StateCommand,
  type Text,
  Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import { type Command, Decoration, Direction, EditorView, keymap } from '@codemirror/view'
import { CHEVRON } from '@orden/markdown/icons'
import { holdersEnd, isHeading } from '@orden/markdown/lead'
import { foldAfterCaret } from './commands'
import { element } from './element'
import { opensFence } from './fence'
import { iconElement } from './icon'
import { OrdenWidget } from './live-preview/widget'
import { drawnAsRead, foldAt, linesIn, readWithin, type Span } from './nodes'
import {
  fold,
  foldsIn,
  openFolds,
  shutAfter,
  shutAt,
  shutChanged,
  shutFolds,
  shutIn,
  shutLines,
  shutting,
  unfold,
} from './shut'

export type FoldLines = readonly [head: number, last: number]
const couldFold = (text: string): boolean => text.trim() !== '' && (holdersEnd(text) > 0 || isHeading(text))
const foldOpenedBy = (state: EditorState, line: Line): Span | null =>
  couldFold(line.text) || opensFence(line.text) ? foldAt(state, line) : null
function enclosingFold(state: EditorState, pos: number): Span | null {
  const start = state.doc.lineAt(pos)
  for (let number = start.number; number >= 1; number--) {
    const range = foldOpenedBy(state, state.doc.line(number))
    if (range && range.to >= pos) return range
  }
  return null
}
function caretFor(state: EditorState, ranges: readonly Span[]): TransactionSpec {
  const head = state.selection.main.head
  let holder: Span | null = null
  for (const range of ranges) {
    if (head <= range.from || head >= range.to) continue
    if (!holder || range.from > holder.from) holder = range
  }
  return holder ? { selection: { anchor: holder.from } } : {}
}
export const toggleFold: StateCommand = (target) => {
  const { state } = target
  const { head } = state.selection.main
  const line = state.doc.lineAt(head)
  const shut = shutAt(state, line)
  const open = shut ? null : enclosingFold(state, head)
  if (shut) openFolds(target, [shut])
  else if (open) shutFolds(target, [open], caretFor(state, [open]))
  return !!(shut ?? open)
}
export const foldHeadings: StateCommand = (target) => {
  const { state } = target
  const ranges: Span[] = []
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
interface Block extends Span {
  depth: number
  folded: boolean
  hidden: boolean
}
function foldableBlocks(state: EditorState): Block[] {
  const shut = foldsIn(state)
  const blocks: Block[] = []
  const holding: Span[] = []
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
  const opening = new Set(shut.flatMap((one) => (one.depth === shallowest ? [one.from] : [])))
  openFolds(
    target,
    shutIn(target.state).filter((one) => opening.has(one.hides.from)),
  )
  return true
}
export const unfoldEverything: StateCommand = (target) => {
  const open = shutIn(target.state)
  if (!open.length) return false
  openFolds(target, open)
  return true
}
export const foldLines = (state: EditorState): FoldLines[] =>
  foldsIn(state)
    .map(({ from, to }): FoldLines => [state.doc.lineAt(from).number, state.doc.lineAt(to).number])
    .sort((one, other) => one[0] - other[0] || one[1] - other[1])
function foldsFor(state: EditorState, lines: readonly FoldLines[]): Span[] {
  const out: Span[] = []
  for (const [head, last] of lines) {
    if (head < 1 || last <= head || last > state.doc.lines) continue
    const { to } = state.doc.line(head)
    out.push({ from: to, to })
  }
  return out
}
const READ_BEFORE_DRAWN = 25
export function withFolds(given: EditorState, lines: readonly FoldLines[]): EditorState {
  const state = given.update({ effects: foldsFor(given, lines).map((range) => fold.of(range)) }).state
  return shutIn(state).length ? readWithin(state, READ_BEFORE_DRAWN) : state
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
      const open = shutAt(view.state, line)
      if (open) openFolds(view, [open])
      else {
        const range = foldAt(view.state, line)
        if (range) shutFolds(view, [range], caretFor(view.state, [range]))
      }
    })
    return slot
  }
}
class MoreWidget extends OrdenWidget {
  toDOM(view: EditorView) {
    const more = element('span', 'orden-folded orden-hand', { 'aria-label': 'Unfold' }, '⋯')
    more.addEventListener('click', () => {
      const open = shutAt(view.state, view.state.doc.lineAt(view.posAtDOM(more)))
      if (open) openFolds(view, [open])
    })
    return more
  }
}
const more = Decoration.replace({ widget: new MoreWidget() })
const hidden = EditorView.decorations.compute([shutLines], (state) =>
  Decoration.set(
    foldsIn(state).map(({ from, to }) => more.range(from, to)),
    true,
  ),
)
const hinges = drawnAsRead(
  ({ state, visible, opens }) =>
    Decoration.set(
      linesIn(state, visible).flatMap((line) => {
        const folded = shutAt(state, line) !== null
        if (!folded && !(couldFold(line.text) && opens(line))) return []
        return [Decoration.widget({ widget: new FoldWidget(folded), side: -1 }).range(line.from)]
      }),
      true,
    ),
  shutChanged,
)
const caretInSight = [
  EditorState.transactionFilter.of((made) => {
    if (made.docChanged || !(made.selection || made.effects.some((effect) => effect.is(fold)))) return made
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
function onwards(toward: Direction, past: (fold: Span, state: EditorState) => number): Command {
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
  const kept: Span[] = []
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
    effects: kept.map(({ from, to }) => unfold.of({ from: set.mapPos(from, 1), to: set.mapPos(to, -1) })),
    scrollIntoView: true,
    userEvent: made.annotation(Transaction.userEvent) ?? 'input',
  }
})
export const folding = (): Extension => [shutting, hidden, Prec.high(caretInSight), hiddenKept, hinges]
