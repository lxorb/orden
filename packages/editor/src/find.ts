import { type EditorState, type Extension, StateEffect } from '@codemirror/state'
import { type Command, EditorView } from '@codemirror/view'
import { lazyPart } from './lazy-part'
import { stillOn } from './shared'

export interface FindSpec {
  query: string
  replace: string
  caseSensitive: boolean
  regexp: boolean
  wholeWord: boolean
}
export const NO_FIND: FindSpec = {
  query: '',
  replace: '',
  caseSensitive: false,
  regexp: false,
  wholeWord: false,
}
export interface FindAsk {
  replace: boolean
  seed: string
  pattern: string
}
const findAsked = StateEffect.define<FindAsk>()
export const remark = StateEffect.define()
const marked = new WeakSet<EditorView>()
export const marksMatches = (view: EditorView): boolean => marked.has(view)
export function markMatches(view: EditorView): () => void {
  marked.add(view)
  view.dispatch({ effects: remark.of(null) })
  return () => {
    marked.delete(view)
    view.dispatch({ effects: remark.of(null) })
  }
}
const PATTERN_SYNTAX = /[\\^$.*+?()[\]{}|]/g
function asTyped(selected: string): string {
  return selected.replace(/\\/g, '\\\\').replace(/\n/g, '\\n')
}
function asPattern(selected: string): string {
  return selected.replace(PATTERN_SYNTAX, '\\$&').replace(/\n/g, '\\n')
}
export function termAt(state: EditorState, regexp = false): string {
  const { from, to, empty } = state.selection.main
  if (empty || to > from + 100) return ''
  const selected = state.sliceDoc(from, to).trim()
  return regexp ? asPattern(selected) : asTyped(selected)
}
export const MOST_COUNTED = 300
export interface FindTally {
  count: number
  current: number
  capped: boolean
  slow?: boolean
}
export const NO_TALLY: FindTally = { count: 0, current: -1, capped: false }
export const SLOW_TALLY: FindTally = { ...NO_TALLY, slow: true }
type Finding = typeof import('./finding')
const engine = lazyPart(
  (): Promise<Finding> => import('./finding'),
  (module) => module.searching(),
)
export const loadFind = engine.load
export function findExtensions(onFind?: (ask: FindAsk) => void, onSlow?: (view: EditorView) => void): Extension {
  return [
    engine.extension(),
    ...(onFind
      ? [
          EditorView.updateListener.of((update) => {
            for (const transaction of update.transactions)
              for (const effect of transaction.effects) if (effect.is(findAsked)) onFind(effect.value)
          }),
        ]
      : []),
    ...(onSlow
      ? [
          EditorView.updateListener.of((update) => {
            const found = engine.loaded()
            if (found?.slow(update.state) && !found.slow(update.startState)) onSlow(update.view)
          }),
        ]
      : []),
  ]
}
const asks =
  (replace: boolean): Command =>
  (view) => {
    void loadFind()
    view.dispatch({
      effects: findAsked.of({
        replace,
        seed: termAt(view.state),
        pattern: termAt(view.state, true),
      }),
    })
    return true
  }
export const openFind = asks(false)
export const openReplace = asks(true)
export async function setFind(view: EditorView, spec: FindSpec): Promise<void> {
  const found = engine.loaded() ?? (await loadFind())
  await found.setQuery(view, spec)
}
export const findTally = (state: EditorState): FindTally => engine.loaded()?.tally(state) ?? NO_TALLY
export const findReady = async (view: EditorView): Promise<boolean> => (await engine.loaded()?.clear(view)) ?? true
const onMatches =
  (pick: (found: Finding) => Command, unasked: Command = () => false): Command =>
  (view) => {
    const found = engine.loaded()
    if (!found?.asked(view.state)) return unasked(view)
    const run = pick(found)
    if (found.cleared(view.state)) return run(view)
    const still = stillOn(view)
    void found.clear(view).then((quick) => quick && still() && found.asked(view.state) && run(view))
    return true
  }
export const findNext = onMatches((found) => found.next, openFind)
export const findPrevious = onMatches((found) => found.previous, openFind)
export const replaceHere = onMatches((found) => found.replaceOne)
export const replaceEverywhere = onMatches((found) => found.replaceEvery)
export const selectEveryMatch = onMatches((found) => found.selectEvery)
export const gotoLine = engine.command((found) => found.gotoLine)
export const selectNextOccurrence = engine.command((found) => found.selectNextOccurrence)
export const selectSelectionMatches = engine.command((found) => found.selectSelectionMatches)
