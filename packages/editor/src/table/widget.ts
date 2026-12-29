import { syntaxTree } from '@codemirror/language'
import { EditorState, type Extension, type SelectionRange, StateEffect } from '@codemirror/state'
import { type Command, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { door } from '@orden/markdown/door'
import { caretWaits, whileInCell } from '../live-preview/reveal'
import { OrdenWidget } from '../live-preview/widget'
import { trustChanged } from '../markup'
import { noteIndex } from '../wikilink/notes'
import { element } from '../element'
import { drawStill, PASTE_TEXT } from './cells'
import { parseLedTable } from './model'
import { noteChanges, tablesKeptApart, taken } from './navigation'
import type { TableLink, TableMenu, TableView } from './view'

export const edited: { table: { flush(): void } | null } = { table: null }
export function flushTableEdits() {
  edited.table?.flush()
}
let Made: typeof TableView | null = null
const still = new Map<HTMLElement, { editor: EditorView; text: TableWidget }>()
export const loadTableView = door(() =>
  import('./view').then((module) => {
    Made = module.TableView
    for (const [dom, { editor, text }] of still) {
      if (editor.contentDOM.contains(dom)) raise(dom, editor, text, editor.state.doc.lineAt(editor.posAtDOM(dom)).from)
    }
    still.clear()
  }),
)
export function withTableView(run: () => void) {
  if (Made) run()
  else void loadTableView().then(run)
}
function raise(dom: HTMLElement, editor: EditorView, { source }: TableWidget, from: number | null) {
  const model = parseLedTable(source)
  if (!Made || !model) return
  const table = new Made(editor, { source, from }, model, dom)
  views.set(dom, table)
  live.add(table)
  drawnIn.set(table, showing.get(editor))
}
export function editableCellAt(view: EditorView, target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null
  const cell = target.closest('td, th')
  if (!(cell instanceof HTMLElement) || cell.getAttribute('contenteditable') !== 'true') return null
  return view.contentDOM.contains(cell) ? cell : null
}
export function pasteIntoCell(cell: HTMLElement, text: string): void {
  cell.focus()
  cell.dispatchEvent(new CustomEvent(PASTE_TEXT, { detail: text }))
}
const views = new WeakMap<HTMLElement, TableView>()
const live = new Set<TableView>()
const showing = new WeakMap<EditorView, object>()
const drawnIn = new WeakMap<TableView, object | undefined>()
export interface CellPlace {
  range: SelectionRange | null
  whole: () => SelectionRange | null
}
const leaving = ViewPlugin.define(
  () => ({
    place: null as CellPlace | null,
    update({ changes, transactions }: ViewUpdate) {
      if (transactions.some(taken)) this.place = null
      else if (this.place?.range) this.place = { ...this.place, range: this.place.range.map(changes) }
    },
  }),
  {
    eventHandlers: {
      focus() {
        this.place = null
      },
    },
  },
)
export function leftCell(editor: EditorView, place: CellPlace) {
  const left = editor.plugin(leaving)
  if (left) left.place = place
}
export function cellPlace(view: object, whole = true): SelectionRange | null {
  let place = view instanceof EditorView ? view.plugin(leaving)?.place : null
  for (const table of live) if (table.editor === view) place = table.writing() ?? place
  return place ? (place.range ?? (whole ? place.whole() : null)) : null
}
export function caretInCell(editor: EditorView, range: SelectionRange, focuses: boolean) {
  const active = document.activeElement
  if (!focuses && active && active !== document.body && !editor.dom.contains(active)) {
    leftCell(editor, { range, whole: () => null })
    return
  }
  for (const table of live) if (table.editor === editor && table.select(range)) return
  editor.dispatch({ selection: range, scrollIntoView: true })
  editor.focus()
}
const focusedIn = (view: EditorView) => [...live].find((table) => table.editor === view && table.focusState())
export const stepInCell =
  (command: Command): Command =>
  (view) =>
    focusedIn(view)?.step(command) ?? command(view)
export const selectAllInCell: Command = (view) => focusedIn(view)?.selectAll() ?? false
const editors = new Set<EditorView>()
function writesInCell(state: EditorState): boolean {
  for (const editor of editors) {
    if (editor.state !== state) continue
    if (editor.plugin(leaving)?.place) return true
    for (const table of live) if (table.editor === editor && table.focusState()) return true
  }
  return false
}
const waiting = EditorState.transactionExtender.of((made) =>
  !taken(made) && writesInCell(made.startState) ? { annotations: whileInCell.of(true) } : null,
)
const noteFocused = StateEffect.define()
const heard = EditorView.focusChangeEffect.of((state, focused) =>
  focused && state.field(caretWaits, false) ? noteFocused.of(null) : null,
)
const tracking = ViewPlugin.define((view) => {
  showing.set(view, {})
  editors.add(view)
  return {
    destroy: () => void editors.delete(view),
    update(update) {
      for (const table of live) {
        if (table.editor === update.view) table.writes = table.writing()?.range?.map(update.changes)
      }
      if (update.docChanged) {
        noteChanges(update.view, update.changes)
        for (const table of live) if (table.editor === update.view) table.track(update.changes, update.state.doc)
      }
      if (update.startState.facet(noteIndex) !== update.state.facet(noteIndex)) {
        for (const table of live) if (table.editor === update.view) table.notesMoved()
      }
      const trusted = trustChanged(update.startState, update.state)
      if (trusted || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        for (const table of live) if (table.editor === update.view) table.noteRead(trusted)
      }
      if (update.docChanged || update.selectionSet || update.viewportChanged) {
        const { ranges } = update.state.selection
        for (const table of live) {
          if (table.editor !== update.view) continue
          const from = table.tracked
          table.covered(
            from !== null &&
              ranges.some((range) => !range.empty && range.from <= from && range.to >= from + table.length),
          )
        }
      }
    },
    docViewUpdate() {
      for (const table of live) if (table.editor === view) table.settle()
    },
  }
})
export const tableTracking: Extension = [leaving, tracking, waiting, heard, tablesKeptApart]
export function tableMenuAt(target: EventTarget | null): TableMenu | null {
  const wrap = target instanceof Element ? target.closest<HTMLElement>('.orden-table-wrap') : null
  return (wrap && views.get(wrap)?.menuAt(target)) ?? null
}
export function tableLinkAt(target: EventTarget | null): TableLink | null {
  const wrap = target instanceof Element ? target.closest<HTMLElement>('.orden-table-wrap') : null
  return (wrap && views.get(wrap)?.linkAt(target)) ?? null
}
export function tableViewAt(editor: EditorView, from: number): TableView | null {
  for (const table of live) if (table.editor === editor && table.span()?.from === from) return table
  return null
}
function placeOf({ state }: EditorView, widget: TableWidget): number | null {
  let place: number | null = null
  for (const set of state.facet(EditorView.decorations)) {
    if (typeof set === 'function') continue
    set.between(0, state.doc.length, (from, _to, { spec }) => {
      if ((spec as { widget?: unknown }).widget === widget) place = state.doc.lineAt(from).from
    })
  }
  return place
}
export class TableWidget extends OrdenWidget {
  constructor(
    readonly source: string,
    readonly writable = true,
  ) {
    super(source, writable)
  }
  toDOM(view: EditorView) {
    const model = parseLedTable(this.source)
    const wrap = element('div', 'orden-table-wrap', { contenteditable: 'false' })
    if (!model) wrap.textContent = this.source
    else if (Made) raise(wrap, view, this, placeOf(view, this))
    else {
      drawStill(wrap, model)
      still.set(wrap, { editor: view, text: this })
      void loadTableView()
    }
    return wrap
  }
  override updateDOM(dom: HTMLElement, view: EditorView, previous: TableWidget) {
    const table = views.get(dom)
    if (!table) {
      const model = still.has(dom) ? parseLedTable(this.source) : null
      if (!model) return false
      drawStill(dom, model)
      still.set(dom, { editor: view, text: this })
      return true
    }
    const model = table.modelFor(this.source)
    if (!model) return false
    const from = placeOf(view, this)
    const moved = table.tracked !== from && previous.source !== this.source
    if (moved && !table.sameTable(model)) return false
    table.adopt({ source: this.source, from }, model)
    return true
  }
  override destroy(dom: HTMLElement) {
    still.delete(dom)
    const table = views.get(dom)
    if (table) {
      const focus = table.focusState()
      const start = table.tracked
      const shown = drawnIn.get(table)
      const { editor, writes } = table
      if (focus) {
        if (writes) leftCell(editor, { range: writes, whole: () => null })
        queueMicrotask(() => {
          if (showing.get(editor) !== shown) return
          const drawn = start === null ? null : tableViewAt(editor, start)
          const place = cellPlace(editor)
          if (drawn) {
            if (!place || !drawn.select(place, false)) drawn.focusCell(focus.at, focus.offset, false)
          } else if (editor.dom.isConnected && !editor.dom.contains(document.activeElement)) {
            if (place) editor.dispatch({ selection: place })
            editor.focus()
          }
        })
      }
      table.destroy()
      views.delete(dom)
      live.delete(table)
    }
    super.destroy(dom)
  }
}
