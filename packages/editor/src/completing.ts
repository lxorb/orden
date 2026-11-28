import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  type Completion,
  completionKeymap,
  completionStatus,
  currentCompletions,
} from '@codemirror/autocomplete'
import { EditorState, type Extension, Prec } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { emojiCompletions } from './emoji'
import { once } from './once'
import { isSlash, listScrollbar, SLASH_TYPED, slashCompletions, slashShape } from './slash'
import { snippetCompletions } from './snippets'
import { tagCompletions } from './tags'
import { wikilinkCompletions } from './wikilink/complete'

const PROSE_PAIRS = Prec.lowest(
  EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{', '"'] } }]),
)
const popupKeys = completionKeymap.filter((binding) => binding.key !== 'Ctrl-Space')
const SVG = 'http://www.w3.org/2000/svg'
function iconOf(completion: Completion): Node | null {
  const shape = slashShape(completion)
  if (shape === undefined) return null
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'orden-slash-icon')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  for (const [tag, attrs] of shape ?? []) {
    const part = document.createElementNS(SVG, tag)
    for (const [name, value] of Object.entries(attrs)) {
      if (value !== undefined) part.setAttribute(name, String(value))
    }
    svg.append(part)
  }
  return svg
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
    override: [slashCompletions, emojiCompletions, snippetCompletions, wikilinkCompletions, tagCompletions],
    icons: false,
    defaultKeymap: false,
    addToOptions: [{ render: iconOf, position: 20 }],
    optionClass: (completion) => (isSlash(completion) ? 'orden-slash-row' : ''),
  }),
  Prec.highest(keymap.of(popupKeys)),
  searchHint,
  listBar,
  ...(pairs ? [closeBrackets(), keymap.of(closeBracketsKeymap), PROSE_PAIRS] : []),
])
