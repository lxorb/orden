import {
  type ChangeDesc,
  type EditorState,
  type Extension,
  type SelectionRange,
  StateEffect,
  StateField,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { calloutHead } from '@orden/markdown/callouts'
import { foldAsRead, type Span } from './nodes'

interface FoldTarget {
  state: EditorState
  dispatch: (transaction: Transaction) => void
}
interface Hidden extends Span {
  readonly moving?: number | undefined
}
interface Shut {
  readonly line: Span
  readonly hides: Hidden
}
const inside = <One extends Span>(one: One, changes: ChangeDesc): One => ({
  ...one,
  from: changes.mapPos(one.from, 1),
  to: changes.mapPos(one.to, -1),
})
export const fold = StateEffect.define<Hidden>({ map: inside })
export const unfold = StateEffect.define<Span>({ map: inside })
const within = ({ from, to, head }: SelectionRange, hides: Span) =>
  head > hides.from && head <= hides.to && !(from <= hides.from && to >= hides.to)
function settled(state: EditorState, lines: readonly Shut[]): Shut[] {
  return lines.flatMap((one) => {
    const line = state.doc.lineAt(one.line.from)
    const read = foldAsRead(state, line)
    if (read === null) return []
    const { from, to } = read ?? { from: line.to, to: Math.max(line.to, one.hides.to) }
    const hides = { from, to, moving: one.hides.moving }
    return state.selection.ranges.some((range) => within(range, hides)) ? [] : [{ line, hides }]
  })
}
const alike = (one: Shut, other: Shut | undefined) =>
  one.line.from === other?.line.from && one.hides.to === other.hides.to && one.hides.moving === other.hides.moving
export const shutLines = StateField.define<readonly Shut[]>({
  create(state) {
    const written: Shut[] = []
    let from = 0
    for (const text of state.doc.iterLines()) {
      const to = from + text.length
      if (calloutHead(text)?.callout.folded) written.push({ line: { from, to }, hides: { from: to, to } })
      from = to + 1
    }
    return settled(state, written)
  },
  update(value, made) {
    const { state, changes, effects } = made
    const lines = new Map<number, Shut>()
    for (const one of value) {
      const line = inside({ from: one.line.from, to: one.line.to }, changes)
      if (line.from < line.to) lines.set(state.doc.lineAt(line.from).from, { line, hides: inside(one.hides, changes) })
    }
    for (const effect of effects) {
      if (effect.is(unfold)) lines.delete(state.doc.lineAt(effect.value.from).from)
      if (!effect.is(fold)) continue
      const line = state.doc.lineAt(effect.value.from)
      lines.set(line.from, { line, hides: effect.value })
    }
    const next = settled(
      state,
      [...lines.values()].sort((one, other) => one.line.from - other.line.from),
    )
    const same = !made.docChanged && next.length === value.length && next.every((one, at) => alike(one, value[at]))
    return same ? value : next
  },
})
export const shutIn = (state: EditorState): readonly Shut[] => state.field(shutLines, false) ?? []
export const shutChanged = ({ startState, state, transactions }: ViewUpdate): boolean =>
  shutIn(startState).length !== shutIn(state).length ||
  transactions.some(({ effects }) => effects.some((one) => one.is(fold) || one.is(unfold)))
export const shutAt = (state: EditorState, { from }: Span): Shut | null =>
  shutIn(state).find((one) => one.line.from === from) ?? null
export const foldsIn = (state: EditorState, from = 0, to = state.doc.length): Span[] =>
  shutIn(state).flatMap(({ hides }) =>
    hides.moving === undefined && hides.from < hides.to && hides.from <= to && hides.to >= from ? [hides] : [],
  )
export function shutAfter({ startState, effects }: Transaction): Span[] {
  const open = effects.flatMap((effect) => (effect.is(unfold) ? [effect.value.from] : []))
  const shut = effects.flatMap((effect) => (effect.is(fold) ? [effect.value] : []))
  return [...shut, ...foldsIn(startState).filter(({ from }) => !open.includes(from))]
}
function movement(view: EditorView): { ms: number; easing: string } {
  const style = getComputedStyle(view.contentDOM)
  const easing = style.getPropertyValue('--ease-in-out').trim()
  return {
    ms: millisecondsIn(style.getPropertyValue('--dur-base')),
    easing: easing || 'ease-in-out',
  }
}
function millisecondsIn(said: string): number {
  const written = said.trim()
  const number = Number.parseFloat(written)
  if (!Number.isFinite(number)) return 0
  return written.endsWith('ms') ? number : number * 1000
}
interface Box {
  height: string
  paddingTop: string
  paddingBottom: string
  borderTopWidth: string
  borderBottomWidth: string
}
const NO_ROOM: Box = {
  height: '0px',
  paddingTop: '0px',
  paddingBottom: '0px',
  borderTopWidth: '0px',
  borderBottomWidth: '0px',
}
function roomOf(el: HTMLElement): Box {
  const style = getComputedStyle(el)
  return {
    height: style.boxSizing === 'border-box' ? `${el.getBoundingClientRect().height}px` : style.height,
    paddingTop: style.paddingTop,
    paddingBottom: style.paddingBottom,
    borderTopWidth: style.borderTopWidth,
    borderBottomWidth: style.borderBottomWidth,
  }
}
interface Move {
  el: HTMLElement
  room: Box
}
function worthMoving(view: EditorView, range: Span): boolean {
  if (range.to <= range.from) return false
  if (range.from < view.viewport.from || range.to > view.viewport.to) return false
  return view.visibleRanges.some((seen) => range.from >= seen.from && range.from <= seen.to)
}
function blockAt(view: EditorView, pos: number): HTMLElement | null {
  const at = view.domAtPos(pos)
  let node: Node | null = at.node === view.contentDOM ? (at.node.childNodes[at.offset] ?? null) : at.node
  while (node && node.parentNode !== view.contentDOM) node = node.parentNode
  return node instanceof HTMLElement ? node : null
}
function boxesOf(view: EditorView, range: Span): Move[] {
  const first = blockAt(view, range.from + 1)
  const moves: Move[] = []
  for (let el: Element | null = first; el instanceof HTMLElement; el = el.nextElementSibling) {
    if (view.posAtDOM(el) > range.to) break
    moves.push({ el, room: roomOf(el) })
  }
  return moves
}
const frame = (room: Box, shown: number): Keyframe => ({
  ...room,
  opacity: String(shown),
  overflow: 'hidden',
})
const animate = (moves: readonly Move[], out: boolean, ms: number, easing: string): Animation[] =>
  moves.map(({ el, room }) =>
    el.animate(out ? [frame(room, 1), frame(NO_ROOM, 0)] : [frame(NO_ROOM, 0), frame(room, 1)], {
      duration: ms,
      easing,
      fill: out ? 'both' : 'backwards',
    }),
  )
const running = ViewPlugin.fromClass(
  class {
    private held: { id: number; animations: Animation[] } | null = null
    update(update: ViewUpdate) {
      const { held } = this
      if (held && !shutIn(update.state).some((one) => one.hides.moving === held.id)) this.stop()
    }
    hold(id: number, animations: Animation[]) {
      this.stop()
      this.held = { id, animations }
    }
    stop() {
      for (const one of this.held?.animations ?? []) one.cancel()
      this.held = null
    }
    destroy() {
      this.stop()
    }
  },
)
let counted = 0
export function shutFolds(target: FoldTarget, ranges: readonly Span[], caret: TransactionSpec = {}): void {
  const view = target instanceof EditorView ? target : null
  const { ms, easing } = view ? movement(view) : { ms: 0, easing: '' }
  const moving = view && ms > 0 ? ranges.filter((range) => worthMoving(view, range)) : []
  if (!view || !moving.length) {
    target.dispatch(target.state.update({ effects: ranges.map((range) => fold.of(range)), ...caret }))
    return
  }
  const id = ++counted
  view.dispatch({
    effects: [
      ...shutIn(view.state).map(({ hides }) => fold.of({ ...hides, moving: undefined })),
      ...ranges.map((range) => fold.of({ ...range, moving: moving.includes(range) ? id : undefined })),
    ],
    ...caret,
  })
  const moves = moving.flatMap((range) => boxesOf(view, range))
  const land = () => {
    const now = shutIn(view.state).filter(({ hides }) => hides.moving === id)
    if (now.length) view.dispatch({ effects: now.map(({ hides }) => fold.of({ ...hides, moving: undefined })) })
  }
  if (!moves.length) {
    land()
    return
  }
  const animations = animate(moves, true, ms, easing)
  view.plugin(running)?.hold(id, animations)
  Promise.all(animations.map((one) => one.finished))
    .then(land)
    .catch(() => undefined)
}
export function openFolds(target: FoldTarget, shut: readonly Shut[]): void {
  const ranges = shut.flatMap(({ hides }) => (hides.moving === undefined ? [hides] : []))
  target.dispatch(target.state.update({ effects: shut.map(({ hides }) => unfold.of(hides)) }))
  const view = target instanceof EditorView ? target : null
  if (!view) return
  const { ms, easing } = movement(view)
  if (ms <= 0) return
  const moves = ranges.filter((range) => worthMoving(view, range)).flatMap((range) => boxesOf(view, range))
  if (!moves.length) return
  const animations = animate(moves, false, ms, easing)
  Promise.all(animations.map((one) => one.finished))
    .then(() => view.requestMeasure())
    .catch(() => undefined)
}
export const shutting: Extension = [shutLines, running]
