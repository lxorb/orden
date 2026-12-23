import { cursorDocStart, cursorPageUp, selectDocStart, selectPageUp } from '@codemirror/commands'
import { EditorSelection, EditorState, type Extension, Facet, type SelectionRange, StateField } from '@codemirror/state'
import { BlockType, type Command, Decoration, type DecorationSet, EditorView, keymap } from '@codemirror/view'
import { frontMatterBlock } from '@orden/markdown/front-matter'
import { element } from './element'
import { OrdenWidget } from './live-preview/widget'
import { measuring } from './measure-again'

export type TitleMount = (host: HTMLElement, view: EditorView) => () => void
const titleMount = Facet.define<TitleMount, TitleMount | null>({ combine: (values) => values.at(-1) ?? null })
class TitleWidget extends OrdenWidget {
  constructor(private readonly mount: TitleMount) {
    super(mount)
  }
  override get estimatedHeight() {
    return 64
  }
  toDOM(view: EditorView) {
    const host = element('div', 'orden-note-head', { contenteditable: 'false' })
    host.style.whiteSpace = 'normal'
    host.addEventListener('mousedown', (event) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return
      if (event.target.closest('button, a, input, [data-title]')) return
      event.preventDefault()
      intoText(view)
    })
    this.onDestroy(host, this.mount(host, view))
    return host
  }
}
function decorated(state: EditorState): DecorationSet {
  const mount = state.facet(titleMount)
  if (!mount) return Decoration.none
  return Decoration.set([Decoration.widget({ widget: new TitleWidget(mount), block: true, side: -0.5 }).range(0)])
}
const heads = StateField.define<DecorationSet>({
  create: decorated,
  update: (value, transaction) => (transaction.docChanged ? value.map(transaction.changes) : value),
  provide: (field) => EditorView.decorations.from(field),
})
export function focusTitle(view: EditorView): boolean {
  const field = view.dom.querySelector<HTMLElement>('.orden-note-head [data-title]')
  if (!field?.hasAttribute('contenteditable')) return false
  field.focus()
  const range = document.createRange()
  range.selectNodeContents(field)
  range.collapse(false)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  return true
}
export function intoText(view: EditorView): void {
  const anchor = frontMatterBlock(view.state.doc.toString())?.to ?? 0
  view.focus()
  view.dispatch({ selection: { anchor: Math.min(anchor, view.state.doc.length) }, scrollIntoView: true })
}
function onFirstRow(view: EditorView): boolean {
  const { head } = view.state.selection.main
  if (view.state.doc.lineAt(head).number !== 1) return false
  const here = view.coordsAtPos(head)
  const top = view.coordsAtPos(0)
  return !here || !top || here.top - top.top <= 2
}
export const upIntoTitle = (view: EditorView): boolean =>
  view.state.selection.main.empty && onFirstRow(view) && focusTitle(view)
const behindHead = (range: SelectionRange): boolean => range.empty && range.head === 0 && range.assoc < 0
const caretUnderHead = EditorState.transactionFilter.of((transaction) => {
  const picked = transaction.selection
  if (!picked?.ranges.some(behindHead)) return transaction
  const ranges = picked.ranges.map((range) => (behindHead(range) ? EditorSelection.cursor(0, 1) : range))
  return [transaction, { selection: EditorSelection.create(ranges, picked.mainIndex), sequential: true }]
})
const topShown = EditorView.scrollHandler.of((view, range) => {
  const scroller = view.scrollDOM
  if (scroller.scrollTop <= 0) return false
  const whole = view.lineBlockAt(range.head)
  const above = view.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop
  if (above + whole.bottom > scroller.clientHeight) return false
  const parts = typeof whole.type === 'number' ? [whole] : whole.type
  const line =
    parts.find((one) => one.type === BlockType.Text && one.from <= range.head && range.head <= one.to) ?? whole
  if (above + line.top >= scroller.scrollTop) return false
  scroller.scrollTop = 0
  return true
})
const withHead =
  (up: Command): Command =>
  (view) => {
    const went = up(view)
    if (!onFirstRow(view)) return went
    view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'end' }) })
    return true
  }
const page = { run: withHead(cursorPageUp), shift: withHead(selectPageUp) }
const start = { run: withHead(cursorDocStart), shift: withHead(selectDocStart) }
const headKeys = keymap.of([
  { key: 'PageUp', ...page },
  { mac: 'Ctrl-ArrowUp', ...page },
  { key: 'Mod-Home', ...start },
  { mac: 'Cmd-ArrowUp', ...start },
])
export const noteTitle = (mount: TitleMount): Extension => [
  headKeys,
  titleMount.of(mount),
  heads,
  measuring,
  caretUnderHead,
  topShown,
]
