import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  type Completion,
  CompletionContext,
  completionKeymap,
  type CompletionResult,
  completionStatus,
  currentCompletions,
} from '@codemirror/autocomplete'
import { EditorState, type Extension, Prec } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { plain } from '@orden/markdown/words'
import { emojiCompletions } from './emoji'
import { svgOf } from './icon'
import { once } from './once'
import { peopleCompletions, type PersonRow } from './people'
import { isSlash, listScrollbar, SLASH_TYPED, slashCompletions, slashShape } from './slash'
import { snippetCompletions } from './snippets'
import { tagCompletions } from './tags'
import { type NoteRow, wikilinkCompletions } from './wikilink/complete'

const PROSE_PAIRS = Prec.lowest(
  EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{', '"'] } }]),
)
const SOURCES = [
  slashCompletions,
  emojiCompletions,
  snippetCompletions,
  wikilinkCompletions,
  tagCompletions,
  peopleCompletions,
]
function together(found: readonly Found[]): Found {
  const first = found.reduce((least, one) => (one && (!least || one.from < least.from) ? one : least), null)
  return first ? { ...first, options: found.flatMap((one) => (one?.from === first.from ? one.options : [])) } : null
}
const personIn = (row: Completion | PersonRow) => ('person' in row ? row.person : null)
const rowKey = (row: Completion | NoteRow) =>
  [row.label, row.detail, 'path' in row && row.path, personIn(row)?.id].join('\n')
type Found = CompletionResult | null
const isHere = (found: readonly (Found | Promise<Found>)[]): found is readonly Found[] =>
  !found.some((one) => one instanceof Promise)
function offered(context: CompletionContext): Found | Promise<Found> {
  const found = SOURCES.map((source) => source(context))
  const live = (all: readonly Found[]): Found => {
    const result = together(all)
    return result && { ...result, update }
  }
  return isHere(found) ? live(found) : Promise.all(found.map((one) => Promise.resolve(one))).then(live)
  function update(was: CompletionResult, from: number, _to: number, { state, pos }: CompletionContext) {
    const now = offered(new CompletionContext(state, pos, context.explicit, context.view))
    if (now instanceof Promise) return null
    const known = new Map(was.options.map((row) => [rowKey(row), row]))
    return now ? { ...now, options: now.options.map((row) => known.get(rowKey(row)) ?? row) } : { from, options: [] }
  }
}
const onScreen = (view: EditorView) => view.dom.querySelector('.cm-tooltip-autocomplete') !== null
const popupKeys = completionKeymap
  .filter(({ key }) => key !== 'Ctrl-Space')
  .map((binding) => ({
    ...binding,
    run: (view: EditorView) => {
      const shown = onScreen(view)
      const done = binding.run?.(view) ?? false
      return shown ? done || completionStatus(view.state) === 'pending' : done && binding.key !== 'Escape'
    },
  }))
function iconOf(completion: Completion): Node | null {
  const person = personIn(completion)
  if (person) return person.face()
  const shape = slashShape(completion)
  if (shape === undefined) return null
  return svgOf({ class: 'orden-slash-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, shape ?? [])
}
const HINT = Decoration.mark({ class: 'orden-slash-hint' })
function hintAt(state: EditorState): DecorationSet {
  const range = state.selection.main
  if (!range.empty || completionStatus(state) !== 'active') return Decoration.none
  if (!currentCompletions(state).some(isSlash)) return Decoration.none
  const line = state.doc.lineAt(range.head)
  if (SLASH_TYPED.exec(line.text.slice(0, range.head - line.from))?.[1] !== '') return Decoration.none
  return Decoration.set(HINT.range(range.head - 1, range.head))
}
const searchHint = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = hintAt(view.state)
    }
    update(update: ViewUpdate) {
      this.decorations = hintAt(update.state)
    }
  },
  { decorations: (plugin) => plugin.decorations },
)
const shownList = (state: EditorState) => currentCompletions(state).length > 0
const listBar = ViewPlugin.fromClass(
  class {
    list: HTMLElement | null = null
    stop: (() => void) | null = null
    constructor(readonly view: EditorView) {}
    update(update: ViewUpdate) {
      if (!this.list && !shownList(update.state)) return
      this.view.requestMeasure({
        key: this,
        read: (view) => view.dom.querySelector<HTMLElement>('.cm-tooltip-autocomplete > ul'),
        write: (list) => this.hold(list),
      })
    }
    hold(list: HTMLElement | null) {
      if (list === this.list) return
      this.stop?.()
      this.stop = null
      this.list = list
      const bar = listScrollbar()
      if (list?.parentElement && bar) this.stop = bar(list, list.parentElement)
    }
    destroy() {
      this.stop?.()
    }
  },
)
export const completing = once((pairs: boolean): Extension => [
  autocompletion({
    override: [offered],
    icons: false,
    fold: plain,
    defaultKeymap: false,
    addToOptions: [{ render: iconOf, position: 20 }],
    optionClass: (completion) => (isSlash(completion) ? 'orden-slash-row' : ''),
  }),
  Prec.highest(keymap.of(popupKeys)),
  searchHint,
  listBar,
  ...(pairs ? [closeBrackets(), keymap.of(closeBracketsKeymap), PROSE_PAIRS] : []),
])
