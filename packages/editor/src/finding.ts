import {
  findNext as libraryNext,
  findPrevious as libraryPrevious,
  getSearchQuery,
  gotoLine as libraryGotoLine,
  highlightSelectionMatches,
  replaceAll as libraryReplaceAll,
  replaceNext as libraryReplaceNext,
  search,
  SearchQuery,
  selectMatches as librarySelectEvery,
  selectNextOccurrence as librarySelectNext,
  selectSelectionMatches as librarySelectMatches,
  setSearchQuery,
} from '@codemirror/search'
import { unfoldEffect } from '@codemirror/language'
import {
  type EditorSelection,
  type EditorState,
  type Extension,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type StateCommand,
  type Text,
} from '@codemirror/state'
import { type Command, Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { fold } from '@orden/markdown/words'
import {
  findAsked,
  type FindSpec,
  type FindTally,
  marksMatches,
  MOST_COUNTED,
  NO_TALLY,
  remark,
  SLOW_TALLY,
} from './find'
import { TRIAL_MS, trialCost } from './find-trial'
import { foldsIn } from './nodes'

interface Vetting {
  doc: Text
  slow: boolean
}
const vetted = StateEffect.define<Text>()
const refused = StateEffect.define()
const vetting = StateField.define<Vetting>({
  create: (state) => ({ doc: state.doc, slow: false }),
  update(was, transaction) {
    let now = was
    for (const effect of transaction.effects) {
      if (effect.is(setSearchQuery)) now = { doc: transaction.state.doc, slow: false }
      else if (effect.is(refused)) now = { doc: transaction.state.doc, slow: true }
      else if (effect.is(vetted) && effect.value === transaction.state.doc) now = { doc: effect.value, slow: false }
    }
    return now
  },
})
const NOTHING = new SearchQuery({ search: '' })
const MULTILINE = /\\[sWDnr]|\n|\r|\[\^/
const flagsOf = (query: SearchQuery): string => (query.caseSensitive ? 'gmu' : 'gmui')
const tried = new WeakMap<Text, Map<string, Promise<number | null>>>()
function costOn(query: SearchQuery, doc: Text): Promise<number | null> {
  const flags = flagsOf(query)
  const key = `${flags}\0${query.search}`
  let held = tried.get(doc)
  if (!held) tried.set(doc, (held = new Map<string, Promise<number | null>>()))
  let verdict = held.get(key)
  if (!verdict) {
    verdict = trialCost(query.search, flags, doc.toString(), !MULTILINE.test(query.search))
    held.set(key, verdict)
  }
  return verdict
}
const BLOCK = 4096
function sameFromStart(was: Text, now: Text): number {
  const end = Math.min(was.length, now.length)
  for (let at = 0; at < end; at += BLOCK) {
    const one = was.sliceString(at, Math.min(end, at + BLOCK))
    const two = now.sliceString(at, Math.min(end, at + BLOCK))
    if (one === two) continue
    let same = 0
    while (one[same] === two[same]) same++
    return at + same
  }
  return end
}
function sameFromEnd(was: Text, now: Text, most: number): number {
  for (let at = 0; at < most; at += BLOCK) {
    const size = Math.min(most, at + BLOCK)
    const one = was.sliceString(was.length - size, was.length - at)
    const two = now.sliceString(now.length - size, now.length - at)
    if (one === two) continue
    let same = 0
    while (one[one.length - 1 - same] === two[two.length - 1 - same]) same++
    return at + same
  }
  return most
}
const AROUND = 65_536
function changedLines(was: Text, now: Text, around: number): string {
  const start = sameFromStart(was, now)
  const end = now.length - sameFromEnd(was, now, Math.min(was.length, now.length) - start)
  if (start === was.length && start === now.length) return ''
  const from = now.lineAt(Math.max(0, start - around)).from
  return now.sliceString(from, now.lineAt(Math.min(now.length, end + around)).to)
}
interface Verdict {
  doc: Text
  quick: boolean
}
async function verdictOn(view: EditorView, query: SearchQuery, still: () => boolean): Promise<Verdict | null> {
  const lines = !MULTILINE.test(query.search)
  let base: { doc: Text; spent: number } | null = null
  for (;;) {
    const { doc } = view.state
    const changed = base ? changedLines(base.doc, doc, lines ? 0 : AROUND) : ''
    const cost: number | null = base
      ? await trialCost(query.search, flagsOf(query), changed, lines)
      : await costOn(query, doc)
    if (!still()) return null
    if (cost === null) return { doc: view.state.doc, quick: false }
    const whole = base && !lines ? (cost * doc.length) / Math.max(changed.length, 1) : cost
    const spent: number = whole + (base?.spent ?? 0)
    if (base && spent > TRIAL_MS) {
      base = null
      continue
    }
    if (view.state.doc === doc) return { doc, quick: true }
    base = { doc, spent: base ? spent : 0 }
  }
}
export function cleared(state: EditorState): boolean {
  const query = getSearchQuery(state)
  return !query.regexp || !query.valid || state.field(vetting, false)?.doc === state.doc
}
export const slow = (state: EditorState): boolean => state.field(vetting, false)?.slow === true
const running = new WeakMap<EditorView, Promise<boolean>>()
export function clear(view: EditorView): Promise<boolean> {
  const held = running.get(view)
  if (held) return held
  const made = (async () => {
    for (;;) {
      const { state } = view
      if (cleared(state)) return true
      const query = getSearchQuery(state)
      const verdict = await verdictOn(view, query, () => getSearchQuery(view.state) === query)
      if (!verdict) continue
      view.dispatch({
        effects: verdict.quick ? vetted.of(verdict.doc) : [setSearchQuery.of(NOTHING), refused.of(null)],
      })
      return verdict.quick
    }
  })().finally(() => running.delete(view))
  running.set(view, made)
  return made
}
export function tally(state: EditorState): FindTally {
  if (slow(state)) return SLOW_TALLY
  const query = getSearchQuery(state)
  if (!query.valid || !cleared(state)) return NO_TALLY
  const { from, to } = state.selection.main
  const cursor = query.getCursor(state)
  let count = 0
  let current = -1
  for (let step = cursor.next(); !step.done; step = cursor.next()) {
    if (step.value.from === from && step.value.to === to) current = count
    count += 1
    if (count >= MOST_COUNTED) return { count, current, capped: true }
  }
  return { count, current, capped: false }
}
const findMarks = Decoration.mark({ class: 'cm-searchMatch' })
const findHere = Decoration.mark({ class: 'cm-searchMatch cm-searchMatch-selected' })
function marksIn(view: EditorView): DecorationSet {
  if (!marksMatches(view)) return Decoration.none
  const query = getSearchQuery(view.state)
  if (!query.valid || !cleared(view.state)) return Decoration.none
  const built = new RangeSetBuilder<Decoration>()
  for (const range of view.visibleRanges) {
    const cursor = query.getCursor(view.state, range.from, range.to)
    let seen = 0
    for (let step = cursor.next(); !step.done; step = cursor.next()) {
      const { from, to } = step.value
      if (to > from) {
        const here = view.state.selection.ranges.some((one) => one.from === from && one.to === to)
        built.add(from, to, here ? findHere : findMarks)
      }
      if (++seen >= MOST_COUNTED) break
    }
  }
  return built.finish()
}
const findHighlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = marksIn(view)
      if (!cleared(view.state)) void clear(view)
    }
    update(update: ViewUpdate) {
      if (!cleared(update.state)) {
        this.decorations = this.decorations.map(update.changes)
        void clear(update.view)
        return
      }
      if (
        update.transactions.some((one) => one.effects.some((effect) => effect.is(remark))) ||
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        !getSearchQuery(update.state).eq(getSearchQuery(update.startState)) ||
        update.state.field(vetting) !== update.startState.field(vetting)
      ) {
        this.decorations = marksIn(update.view)
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
)
const STEPPED = 'select.search'
const begun = StateField.define<EditorSelection>({
  create: (state) => state.selection,
  update: (was, transaction) =>
    (transaction.selection && !transaction.isUserEvent(STEPPED)) ||
    transaction.effects.some((effect) => effect.is(findAsked))
      ? transaction.newSelection
      : was.map(transaction.changes),
})
export const searching = (): Extension => [search(), vetting, begun, findHighlighter, highlightSelectionMatches()]
export function queryFor(spec: FindSpec): SearchQuery {
  return new SearchQuery({
    search: spec.query,
    replace: spec.replace,
    literal: !spec.regexp,
    caseSensitive: spec.caseSensitive,
    fold,
    regexp: spec.regexp,
    wholeWord: spec.wholeWord,
  })
}
const asking = new WeakMap<EditorView, number>()
export async function setQuery(view: EditorView, spec: FindSpec): Promise<void> {
  const query = queryFor(spec)
  const turn = (asking.get(view) ?? 0) + 1
  asking.set(view, turn)
  const verdict =
    !query.regexp || !query.valid ? { quick: true } : await verdictOn(view, query, () => asking.get(view) === turn)
  if (!verdict) return
  view.dispatch({
    effects: verdict.quick ? setSearchQuery.of(query) : [setSearchQuery.of(NOTHING), refused.of(null)],
  })
}
export const asked = (state: EditorState): boolean => getSearchQuery(state).valid
function unfolding<Target extends Parameters<StateCommand>[0]>(
  command: (target: Target) => boolean,
): (target: Target) => boolean {
  return (target) => {
    if (!command(target)) return false
    const { state } = target
    const shut = state.selection.ranges.flatMap((range) =>
      foldsIn(state, range.from, range.to)
        .filter(({ from, to }) => from < range.to && to > range.from)
        .map((fold) => unfoldEffect.of(fold)),
    )
    if (shut.length) target.dispatch(state.update({ effects: shut }))
    return true
  }
}
export const next: Command = unfolding(libraryNext)
export const previous: Command = unfolding(libraryPrevious)
export const first: Command = (view) => {
  const selection = view.state.field(begun)
  view.dispatch({ selection: { anchor: selection.main.from }, userEvent: STEPPED })
  if (!asked(view.state) || !next(view)) view.dispatch({ selection, userEvent: STEPPED, scrollIntoView: true })
  return true
}
export const replaceOne: Command = unfolding(libraryReplaceNext)
export const replaceEvery: Command = libraryReplaceAll
export const gotoLine: Command = libraryGotoLine
export const selectEvery: Command = unfolding(librarySelectEvery)
export const selectNextOccurrence: StateCommand = unfolding(librarySelectNext)
export const selectSelectionMatches: StateCommand = unfolding(librarySelectMatches)
