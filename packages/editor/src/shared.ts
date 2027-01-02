import { history, invertedEffects, isolateHistory, redo, undo } from '@codemirror/commands'
import {
  type ChangeDesc,
  ChangeSet,
  type ChangeSpec,
  EditorSelection,
  EditorState,
  type Extension,
  type StateCommand,
  StateEffect,
  StateField,
  Text,
  Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import { type Command, EditorView } from '@codemirror/view'
import { fold } from '@orden/rooms/fold'
import { external, isExternal } from './external'

export interface DocView {
  readonly state: EditorState
  dispatch(spec: TransactionSpec): void
  readonly composing?: boolean
  readonly hasFocus?: boolean
}
interface Place {
  anchor: number
  head: number
}
export interface Caret extends Place {
  typed: boolean
}
function endOf(changes: ChangeSet): Place {
  let head = 0
  changes.iterChangedRanges((_fromA, _toA, _fromB, toB) => (head = toB))
  return { anchor: head, head }
}
const setShared = StateEffect.define<SharedDoc | null>()
const sharedField = StateField.define<SharedDoc | null>({
  create: () => null,
  update: (current, transaction) => {
    for (const effect of transaction.effects) if (effect.is(setShared)) return effect.value
    return current
  },
})
export const sharedOf = (state: EditorState): SharedDoc | null => state.field(sharedField, false) ?? null
export const documentOf = (view: Pick<DocView, 'state'>): SharedDoc | null => sharedOf(view.state)
export interface HeldPlace {
  at: EditorSelection
}
function carriedPast(selection: EditorSelection, changes: ChangeDesc, side: number): EditorSelection {
  const ranges = selection.ranges.map((range) => {
    const moved = range.map(changes, side)
    return changes.touchesRange(range.from + 1, range.to - 1)
      ? EditorSelection.cursor(side < 0 ? moved.from : moved.to)
      : moved
  })
  return EditorSelection.create(ranges, selection.mainIndex)
}
export function stillOn(view: Pick<DocView, 'state'>): () => boolean {
  const note = documentOf(view)
  return () => documentOf(view) === note
}
export const letGo = (view: DocView) => documentOf(view)?.leave(view)
export const COMPOSITION_SETTLES = 50
const cellComposes = new WeakMap<DocView, () => boolean>()
export const composedBy = (view: DocView, composes: () => boolean) => void cellComposes.set(view, composes)
interface Landing {
  view: DocView
  selection: EditorSelection
}
interface Replacement {
  from: number
  to: number
  insert: string
}
export type Made = 'reader' | 'outside' | 'room'
export interface Mark {
  id: string
  undone: boolean
}
const marked = StateEffect.define<Mark>()
const marksKept = invertedEffects.of((transaction) =>
  transaction.effects.flatMap((effect) =>
    effect.is(marked) ? [marked.of({ id: effect.value.id, undone: !effect.value.undone })] : [],
  ),
)
const leads = (unit: number) => unit >= 0xd800 && unit <= 0xdbff
const trails = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff
const HALVES = /\p{Surrogate}/gu
function parted(doc: Text, at: number): boolean {
  if (at <= 0 || at >= doc.length) return false
  const halves = doc.sliceString(at - 1, at + 1)
  return leads(halves.charCodeAt(0)) && trails(halves.charCodeAt(1))
}
const wholeCharacters = EditorState.transactionFilter.of((made) => {
  if (!made.docChanged || isExternal(made)) return made
  const before = made.startState.doc
  const doc = made.newDoc
  const mended: ChangeSpec[] = []
  made.changes.iterChanges((fromA, toA, fromB, toB) => {
    const first = parted(before, fromA) && !parted(doc, fromB)
    const second = parted(before, toA) && !parted(doc, toB)
    if (first && second && fromA === toA) {
      mended.push({ from: fromB, insert: doc.sliceString(toB, toB + 1) })
      mended.push({ from: toB, to: toB + 1 })
    } else {
      if (first) mended.push({ from: fromB - 1, to: fromB })
      if (second) mended.push({ from: toB, to: toB + 1 })
    }
    const start = Math.max(fromB - 1, 0)
    const words = doc.sliceString(start, Math.min(toB + 1, doc.length))
    for (const { index } of words.matchAll(HALVES)) {
      const at = start + index
      if (at >= fromB && at < toB) mended.push({ from: at, to: at + 1 })
    }
  })
  return mended.length ? [made, { changes: mended, sequential: true }] : made
})
const ANSWER = 'answer'
const BY = '.by.'
export const byAi = (ai: string, userEvent = ANSWER): string => `${userEvent}${BY}${ai}`
type AiWrote = (where: () => string | null, ai: string) => void
let aiWrote: AiWrote | null = null
export function setAiWrote(next: AiWrote | null) {
  aiWrote = next
}
const RUNS = ['input.type', 'delete.backward', 'delete.forward', 'delete.group']
const STEPS_KEPT = 10_000
export const undoSteps: Extension = [
  history({ minDepth: STEPS_KEPT }),
  EditorState.transactionFilter.of((made) => {
    if (!made.docChanged || isExternal(made) || !made.newDoc.eq(made.startState.doc)) return made
    const { newSelection: selection, effects, scrollIntoView } = made
    return { selection, effects, scrollIntoView }
  }),
  EditorState.transactionExtender.of((made) =>
    !made.docChanged ||
    made.annotation(Transaction.addToHistory) === false ||
    RUNS.some((event) => made.isUserEvent(event))
      ? null
      : { annotations: isolateHistory.of('full') },
  ),
]
const documentState = (doc: string | Text): EditorState =>
  EditorState.create({
    doc,
    extensions: [undoSteps, marksKept, wholeCharacters, EditorState.allowMultipleSelections.of(true)],
  })
export interface Heard {
  changes: ChangeSet
  before: Text
  by: Made
  marks: readonly Mark[]
}
export interface Stepped {
  userEvent: string
  marks?: readonly Mark[]
}
const REMEMBERED = 400
function holds(doc: Text, words: string): boolean {
  if (doc.length !== words.length) return false
  let at = 0
  for (const chunk = doc.iter(); !chunk.next().done; at += chunk.value.length)
    if (!words.startsWith(chunk.value, at)) return false
  return true
}
function eachRun([write, ...rest]: (() => void)[]) {
  try {
    write?.()
  } finally {
    if (rest.length) eachRun(rest)
  }
}
export const docOf = (words: string): Text => Text.of(words.split(/\r\n?|\n/))
export function putIn({ from, to = from }: { from: number; to?: number }, words: string, after = '') {
  return {
    changes: { from, to, insert: docOf(words + after) },
    range: EditorSelection.cursor(from + docOf(words).length),
  }
}
export function typedOver(place: { from: number; to?: number }, words: string, userEvent = 'input', after = '') {
  const { changes, range: selection } = putIn(place, words, after)
  return { changes, selection, scrollIntoView: true, userEvent }
}
export type InWords<Note> = Note & { readonly live: SharedDoc }
export const inWords = <Note extends { readonly live: SharedDoc | null }>(note: Note): note is InWords<Note> =>
  note.live !== null
export class SharedDoc {
  private state: EditorState
  private readonly views = new Set<DocView>()
  onChange: ((doc: Text, arrived?: boolean) => void) | null = null
  onLocal: ((changes: ChangeSet) => void) | null = null
  where: () => string | null = () => null
  private recent: { before: Text; changes: ChangeSet; by: Made; at: number }[] = []
  private held: ChangeSet | null = null
  private readonly places = new Set<HeldPlace>()
  private landing: HeldPlace | null = null
  private waiting: (() => void)[] = []
  hold(selection: EditorSelection): HeldPlace {
    const place = { at: selection }
    this.places.add(place)
    return place
  }
  land(place: HeldPlace, write: () => void) {
    this.waiting.push(() => {
      this.landing = place
      try {
        write()
      } finally {
        this.places.delete(place)
      }
    })
    this.settle()
  }
  get holdingBack(): boolean {
    return this.held !== null
  }
  private readonly listeners = new Set<(heard: Heard) => void>()
  private readonly carets = new Set<(caret: Caret) => void>()
  private told: Text
  constructor(doc: string | Text = '') {
    this.state = documentState(doc)
    this.told = this.state.doc
  }
  get text(): Text {
    return this.state.doc
  }
  get roomWords(): Text {
    return this.held ? this.held.apply(this.state.doc) : this.state.doc
  }
  get panes(): number {
    return this.views.size
  }
  join(view: DocView) {
    if (this.views.has(view)) return
    const was = documentOf(view)
    if (was !== this) was?.leave(view)
    this.views.add(view)
    const same = view.state.doc.eq(this.state.doc)
    if (same && was === this) return
    view.dispatch({
      ...(same ? {} : { changes: { from: 0, to: view.state.doc.length, insert: this.state.doc } }),
      effects: setShared.of(this),
      annotations: external.of(true),
    })
  }
  handOver(leaving: DocView, taking: DocView) {
    this.drop(leaving)
    this.join(taking)
    this.settle()
  }
  holding(holds: (state: EditorState) => boolean): DocView | null {
    for (const view of this.views) if (holds(view.state)) return view
    return null
  }
  leave(view: DocView) {
    this.drop(view)
    this.settle()
  }
  private drop(view: DocView) {
    if (!this.views.delete(view)) return
    if (documentOf(view) === this) view.dispatch({ effects: setShared.of(null), annotations: external.of(true) })
  }
  local(
    changes: ChangeSet,
    selection: EditorSelection,
    from: DocView | null,
    userEvent?: string,
    before?: EditorSelection,
  ) {
    if (before && !before.eq(this.state.selection)) this.select(before)
    const [event, ai] = userEvent?.split(BY) ?? []
    const made = this.state.update({
      changes,
      selection,
      filter: false,
      ...(event ? { userEvent: event === ANSWER ? 'input.type' : event } : {}),
    })
    this.state = made.state
    this.carry(changes, from)
    this.made(changes)
    this.took(made, 'reader')
    this.tell(event === ANSWER ? endOf(changes) : selection.main, true)
    if (ai) aiWrote?.(this.where, ai)
    this.settle()
  }
  selected(selection: EditorSelection, userEvent?: string) {
    this.select(selection, userEvent)
    this.tell(selection.main, false)
  }
  private select(selection: EditorSelection, userEvent?: string) {
    const length = this.state.doc.length
    if (selection.ranges.some((range) => range.to > length)) return
    this.state = this.state.update({ selection, ...(userEvent ? { userEvent } : {}) }).state
  }
  replace(text: string, recorded = true, changes?: readonly Replacement[]): boolean {
    let change: readonly Replacement[] | Replacement
    if (changes) {
      if (!changes.length) return false
      change = changes
    } else {
      const held = this.state.doc.toString()
      if (held === text) return false
      change = fold(held, text) ?? { from: 0, to: held.length, insert: text }
    }
    const asked = this.state.changes(change)
    const made = this.state.update({
      changes: asked,
      annotations: Transaction.addToHistory.of(recorded),
    })
    this.state = made.state
    this.carry(made.changes, null)
    this.made(made.changes)
    this.took(made, recorded ? 'outside' : 'room')
    return made.changes === asked && this.state === made.state
  }
  edit(changes: readonly Replacement[] | ChangeSet, stepped?: Stepped): ChangeSet {
    const made = this.state.update({
      changes,
      ...(stepped ? { userEvent: stepped.userEvent } : {}),
      effects: (stepped?.marks ?? []).map((mark) => marked.of(mark)),
    })
    this.state = made.state
    this.carry(made.changes, null)
    this.made(made.changes)
    this.took(made, 'outside')
    if (!made.changes.empty) this.tell(endOf(made.changes), true)
    return made.changes
  }
  arrived(changes: readonly Replacement[] | ChangeSet) {
    if (this.held || this.composing()) {
      const length = this.held ? this.held.newLength : this.state.doc.length
      const set = changes instanceof ChangeSet ? changes : ChangeSet.of(changes, length)
      this.held = this.held ? this.held.compose(set) : set
      this.settle()
      return
    }
    const made = this.state.update({
      changes,
      annotations: Transaction.addToHistory.of(false),
      filter: false,
    })
    this.state = made.state
    this.carry(made.changes, null)
    this.onChange?.(this.state.doc, true)
    this.took(made, 'room')
  }
  announce(effects: readonly StateEffect<unknown>[]) {
    if (!effects.length) return
    for (const view of this.views)
      view.dispatch({ effects: [...effects], annotations: external.of(true), filter: false })
  }
  undo(asked: DocView): boolean {
    return this.step(undo, asked)
  }
  redo(asked: DocView): boolean {
    return this.step(redo, asked)
  }
  private step(command: StateCommand, asked: DocView): boolean {
    const made: { transaction: Transaction | null } = { transaction: null }
    const ran = command({
      state: this.state,
      dispatch: (transaction) => {
        made.transaction = transaction
      },
    })
    const done = made.transaction
    if (!ran || !done) return false
    this.state = done.state
    this.carry(done.changes, null, { view: asked, selection: done.state.selection })
    this.made(done.changes)
    this.took(done, 'reader')
    this.tell(done.state.selection.main, true)
    return true
  }
  carried(edits: readonly Replacement[], before: string): Replacement[] | null {
    const since = this.since(before)
    if (!since) return null
    if (since.empty) return edits.map((edit) => ({ ...edit }))
    const out: Replacement[] = []
    ChangeSet.of(edits, before.length)
      .map(since)
      .iterChanges((from, to, _fromB, _toB, inserted) => {
        out.push({ from, to, insert: inserted.toString() })
      })
    return out
  }
  since(before: string): ChangeSet | null {
    let carried = ChangeSet.empty(this.state.doc.length)
    if (holds(this.state.doc, before)) return carried
    for (let at = this.recent.length - 1; at >= 0; at--) {
      const step = this.recent[at]
      if (!step) break
      carried = step.changes.compose(carried)
      if (holds(step.before, before)) return carried
    }
    return null
  }
  withoutOwn(): Text {
    let words = this.state.doc
    let past = ChangeSet.empty(words.length)
    for (let at = this.recent.length - 1, doc = words; at >= 0 && doc !== this.told; at--) {
      const step = this.recent[at]
      if (!step) break
      if (step.by === 'room') past = step.changes.compose(past)
      else {
        const back = step.changes.invert(step.before)
        words = back.map(past).apply(words)
        past = past.map(back, true)
      }
      doc = step.before
    }
    this.told = this.state.doc
    return words
  }
  touchedWithin(ms: number, now = performance.now()): { from: number; to: number }[] {
    const touched: { from: number; to: number }[] = []
    let later = ChangeSet.empty(this.state.doc.length)
    for (let at = this.recent.length - 1; at >= 0; at--) {
      const step = this.recent[at]
      if (!step || now - step.at > ms) break
      if (step.by === 'reader') {
        step.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
          touched.push({ from: later.mapPos(fromB, -1), to: later.mapPos(toB, 1) })
        })
      }
      later = step.changes.compose(later)
    }
    return touched
  }
  get readerAt(): number | null {
    for (let at = this.recent.length - 1; at >= 0; at--) {
      const step = this.recent[at]
      if (step?.by === 'reader') return step.at
    }
    return null
  }
  listen(listener: (heard: Heard) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  caret(listener: (caret: Caret) => void): () => void {
    this.carets.add(listener)
    return () => this.carets.delete(listener)
  }
  private tell({ anchor, head }: Place, typed: boolean) {
    for (const listener of [...this.carets]) listener({ anchor, head, typed })
  }
  private took(made: Transaction, by: Made) {
    let side = -1
    for (const place of this.places) {
      place.at = carriedPast(place.at, made.changes, side)
      if (place === this.landing) side = 1
    }
    this.landing = null
    this.recent.push({ before: made.startState.doc, changes: made.changes, by, at: performance.now() })
    if (this.recent.length > REMEMBERED * 2) this.recent = this.recent.slice(-REMEMBERED)
    if (!this.listeners.size) return
    const marks = made.effects.flatMap((effect) => (effect.is(marked) ? [effect.value] : []))
    const heard: Heard = { changes: made.changes, before: made.startState.doc, by, marks }
    for (const listener of [...this.listeners]) listener(heard)
  }
  private made(changes: ChangeSet) {
    if (this.held) {
      const theirs = this.held
      this.held = theirs.map(changes)
      this.onLocal?.(changes.map(theirs, true))
    } else {
      this.onLocal?.(changes)
    }
    this.onChange?.(this.state.doc)
  }
  private composing(): boolean {
    for (const view of this.views) if (view.composing || cellComposes.get(view)?.()) return true
    return false
  }
  settle() {
    if (this.composing()) return
    const { held } = this
    this.held = null
    if (held && !held.empty) this.arrived(held)
    eachRun(this.waiting.splice(0))
  }
  private carry(changes: ChangeSet, from: DocView | null, landing?: Landing) {
    for (const view of this.views) {
      if (view === from) continue
      view.dispatch({
        changes,
        ...(landing?.view === view ? { selection: landing.selection, scrollIntoView: true } : {}),
        annotations: external.of(true),
        filter: false,
      })
    }
  }
}
export const sharing = (): Extension => [
  sharedField,
  wholeCharacters,
  EditorState.transactionExtender.of((transaction) =>
    sharedOf(transaction.startState) ? { annotations: Transaction.addToHistory.of(false) } : null,
  ),
  EditorView.domEventHandlers({
    compositionend: (_event, view) => {
      setTimeout(() => documentOf(view)?.settle(), 0)
    },
  }),
]
export const undoEdit: Command = (view) => {
  if (view.state.readOnly) return false
  const shared = documentOf(view)
  return shared ? shared.undo(view) : undo(view)
}
export const redoEdit: Command = (view) => {
  if (view.state.readOnly) return false
  const shared = documentOf(view)
  return shared ? shared.redo(view) : redo(view)
}
export function fromInput(inputType: string): Command | null {
  if (inputType === 'historyUndo') return undoEdit
  if (inputType === 'historyRedo') return redoEdit
  return null
}
