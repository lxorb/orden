import { untilLoaded } from '@orden/contracts'
import { bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { EditorState, type Extension, Prec, type Text, Transaction } from '@codemirror/state'
import type { Cover } from '@orden/markdown/cover'
import {
  crosshairCursor,
  dropCursor,
  EditorView,
  highlightActiveLine,
  keymap,
  type PluginValue,
  rectangularSelection,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view'
import { remoteCarets } from './carets'
import { external } from './external'
import { blockHandles } from './block/handle'
import { landing } from './landing'
import { folding, foldsChanged, type FoldLines, withFolds } from './fold'
import {
  type CarriedFiles,
  imageHandling,
  type ImageNotes,
  imageNotes,
  imageResolver,
  type ImageResolver,
  type ImageSink,
  type Storing,
} from './images'
import { keyboardHelp } from './keyboard-help'
import { linkClicks, type LinkPress, linkOpener, modifierWatch } from './links'
import { tagClicks, tagOpener, type TagOpener } from './tag-press'
import { coverMover, keptCoverExtension } from './live-preview/kept-cover'
import { measuring } from './measure-again'
import { noteTitle, type TitleMount, upIntoTitle } from './note-title'
import { trustedMarkup } from './markup'
import { blockNamer } from './wikilink/block-namer'
import { noteCarrier, noteDrops } from './wikilink/drop'
import { noteClicks } from './wikilink/follow'
import { notePreviews, type PreviewMount, previewEditor } from './wikilink/hover'
import {
  type LinkWrite,
  linkWriter,
  type NoteIndex,
  noteIndexExtension,
  noteOpener,
  type NoteOpener,
} from './wikilink/notes'
import { codeHighlighting } from './code-theme'
import { type FindAsk, findExtensions } from './find'
import { closeFence, continueInCode, continueLists, leaveQuote, listsNumbered, oneCloser } from './commands'
import { deleteMarkup } from './nodes'
import { composedAtACaret } from './composing'
import { refuseControlCharacters } from './control'
import { ordenBindings, standardBindings, unclaimedKeymap } from './keymap'
import { richCopy } from './copy'
import { richPaste } from './paste'
import { ordenSelection } from './selection/layer'
import { steppingKeymap } from './live-preview/stepping'
import { openTail, openTailDown } from './tail'
import { aiPlace } from './ai/run'
import { completionExtensions, modeExtensions } from './modes'
import { parseAhead } from './parse-ahead'
import { popupRoom } from './popup-room'
import { documentOf, fromInput, type SharedDoc, sharing, undoSteps } from './shared'
import { boundKeymap, type KeyOverrides, shortcutExtensions } from './shortcuts'
import { tableBindings } from './table/keymap'
import { ordenHighlightStyle, ordenEditorTheme } from './theme'
import { signsAsPressed } from './typography'

export interface StateOptions {
  doc?: string
  selection?: { anchor: number; head?: number }
  shared?: SharedDoc
  onChange?: (doc: Text) => void
  onImage?: ImageSink
  whileStoring?: Storing
  carriedFiles?: CarriedFiles
  resolveImage?: ImageResolver
  imageNotes?: ImageNotes
  onSelection?: (view: EditorView) => void
  openLink?: (href: string, press: LinkPress) => void
  shortcuts?: KeyOverrides
  notes?: NoteIndex
  openNote?: NoteOpener
  onCard?: boolean
  openTag?: TagOpener
  nameBlock?: (path: string, line: number) => Promise<string | null>
  writeLink?: (target: LinkWrite) => string
  carriedNotes?: (transfer: DataTransfer | null) => readonly string[]
  folds?: readonly FoldLines[]
  onFind?: (ask: FindAsk) => void
  onFindSlow?: (view: EditorView) => void
  trustedMarkup?: boolean
  place?: string
  cover?: Cover | null
  moveCover?: (position: number) => void
  title?: TitleMount
  editPreview?: PreviewMount
  coveredBelow?: () => number
  readOnly?: boolean
}
export interface EditorOptions extends StateOptions {
  parent: HTMLElement
}
const carried: Extension[] = []
export function carryIntoEditors(extension: Extension): void {
  if (!carried.includes(extension)) carried.push(extension)
}
const heldByAWidget = (_event: Event, { root, contentDOM }: EditorView) =>
  root.activeElement !== contentDOM && contentDOM.contains(root.activeElement)
export function editorState(options: StateOptions): EditorState {
  const { doc = '', onChange, onImage, resolveImage, onSelection } = options
  const { openLink, openNote, nameBlock, writeLink, shared, selection, folds } = options
  const { editPreview, carriedNotes } = options
  const text = shared ? shared.text : doc
  const state = EditorState.create({
    doc: text,
    ...(selection ? { selection: { anchor: Math.min(Math.max(0, selection.anchor), text.length) } } : {}),
    extensions: [
      undoSteps,
      Prec.highest(EditorView.domEventHandlers({ cut: heldByAWidget, paste: heldByAWidget })),
      Prec.high(
        EditorView.domEventHandlers({
          beforeinput(event, view) {
            const command = fromInput(event.inputType)
            if (!command) return false
            event.preventDefault()
            return command(view)
          },
        }),
      ),
      EditorView.domEventObservers({ 'orden-keyboard-home': (_event, view) => view.focus() }),
      composedAtACaret,
      refuseControlCharacters(),
      sharing(),
      listsNumbered,
      folding(),
      options.onCard ? EditorView.editorAttributes.of({ class: 'orden-on-card' }) : blockHandles(),
      landing(),
      remoteCarets(),
      ...carried,
      ordenSelection(),
      EditorState.allowMultipleSelections.of(true),
      EditorView.clickAddsSelectionRange.of((event) => event.altKey && !event.shiftKey),
      rectangularSelection({ eventFilter: (event) => event.altKey && event.shiftKey }),
      crosshairCursor(),
      dropCursor(),
      indentOnInput(),
      bracketMatching(),
      highlightActiveLine(),
      findExtensions(options.onFind, options.onFindSlow),
      EditorView.lineWrapping,
      ...(options.coveredBelow ? [coveredBelow(options.coveredBelow)] : []),
      EditorView.contentAttributes.of({ class: 'orden-write' }),
      keyboardHelp,
      signsAsPressed,
      syntaxHighlighting(ordenHighlightStyle),
      codeHighlighting,
      modeExtensions(text.length, options.readOnly === true),
      mathsPreview,
      measuring,
      parseAhead,
      completionExtensions(),
      popupRoom,
      ...(onImage ? [imageHandling(onImage, options.carriedFiles, options.whileStoring)] : []),
      richPaste(),
      richCopy(),
      openTail(),
      ...(resolveImage ? [imageResolver.of(resolveImage)] : []),
      ...(options.imageNotes ? [imageNotes.of(options.imageNotes)] : []),
      linkClicks,
      ...(openLink ? [linkOpener.of(openLink)] : []),
      modifierWatch,
      noteClicks,
      notePreviews,
      noteIndexExtension(options.notes),
      trustedMarkup(options.trustedMarkup),
      ...(options.place ? [aiPlace.of(options.place)] : []),
      keptCoverExtension(options.cover),
      ...(options.moveCover ? [coverMover.of(options.moveCover)] : []),
      ...(options.title ? [noteTitle(options.title), keymap.of([{ key: 'ArrowUp', run: upIntoTitle }])] : []),
      ...(openNote ? [noteOpener.of(openNote)] : []),
      tagClicks,
      ...(options.openTag ? [tagOpener.of(options.openTag)] : []),
      ...(nameBlock ? [blockNamer.of(nameBlock)] : []),
      ...(writeLink ? [linkWriter.of(writeLink)] : []),
      noteDrops,
      ...(carriedNotes ? [noteCarrier.of(carriedNotes)] : []),
      ...(editPreview ? [previewEditor.of(editPreview)] : []),
      ordenEditorTheme,
      Prec.highest(keymap.of([{ key: 'Enter', run: closeFence }])),
      oneCloser,
      Prec.high(
        keymap.of([
          { key: 'Enter', run: leaveQuote },
          { key: 'Enter', run: continueLists },
          { key: 'Enter', run: continueInCode },
          { key: 'Backspace', run: deleteMarkup },
        ]),
      ),
      shortcutExtensions(options.shortcuts),
      boundKeymap([...tableBindings, ...ordenBindings, ...standardBindings]),
      keymap.of([{ key: 'ArrowDown', run: openTailDown }]),
      keymap.of(steppingKeymap),
      keymap.of(unclaimedKeymap),
      EditorView.updateListener.of((update) => {
        const pushed = update.transactions.some((one) => one.annotation(external))
        if (!pushed && (update.docChanged || update.selectionSet || update.focusChanged)) {
          const document = documentOf(update.view)
          const userEvent = update.transactions
            .map((one) => one.annotation(Transaction.userEvent))
            .find((one) => one !== undefined)
          if (!update.docChanged) {
            if (update.selectionSet) document?.selected(update.state.selection, userEvent)
          } else if (document) {
            document.local(update.changes, update.state.selection, update.view, userEvent, update.startState.selection)
          } else onChange?.(update.state.doc)
          document?.moved({
            head: update.state.selection.main.head,
            focused: update.view.hasFocus,
            typed: update.docChanged,
          })
        }
        if (update.selectionSet || update.docChanged || update.focusChanged || foldsChanged(update)) {
          onSelection?.(update.view)
        }
      }),
    ],
  })
  return withFolds(state, folds ?? [])
}
function hasDollar(text: Text): boolean {
  for (const iter = text.iter(); !iter.next().done;) if (iter.value.includes('$')) return true
  return false
}
const mathsPreview = ViewPlugin.fromClass(
  class {
    private inner: (PluginValue & { update(update: ViewUpdate): void }) | null = null
    private asked = false
    private gone = false
    constructor(view: EditorView) {
      if (hasDollar(view.state.doc)) this.open(view)
    }
    update(update: ViewUpdate) {
      if (this.inner) {
        this.inner.update(update)
        return
      }
      update.changes.iterChanges((_a, _b, _c, _d, inserted) => {
        if (hasDollar(inserted)) this.open(update.view)
      })
    }
    private open(view: EditorView) {
      if (this.asked) return
      this.asked = true
      void untilLoaded(() => import('./maths-preview')).then(({ openPreview }) => {
        if (!this.gone) this.inner = openPreview(view)
      })
    }
    destroy() {
      this.gone = true
      this.inner?.destroy?.()
    }
  },
)
export function caretInSight(view: EditorView): void {
  const { head } = view.state.selection.main
  view.dispatch({ effects: EditorView.scrollIntoView(head, { y: 'nearest', yMargin: 24 }) })
}
const coveredBelow = (covered: () => number): Extension => [
  EditorView.scrollMargins.of(() => ({ bottom: covered() })),
  ViewPlugin.define((view) => {
    let letters = ''
    const sizes =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            const now = getComputedStyle(view.contentDOM).fontSize
            if (letters && letters !== now && covered()) caretInSight(view)
            letters = now
          })
        : null
    sizes?.observe(view.contentDOM)
    return { destroy: () => sizes?.disconnect() }
  }),
]
export function createEditor(options: EditorOptions): EditorView {
  const view = new EditorView({ parent: options.parent, state: editorState(options) })
  view.scrollDOM.addEventListener('focus', () => {
    const over = new AbortController()
    const back = () => {
      over.abort()
      if (view.root.activeElement === view.scrollDOM) view.contentDOM.focus({ preventScroll: true })
    }
    for (const end of ['mouseup', 'contextmenu', 'dragend'])
      document.addEventListener(end, back, { signal: over.signal })
  })
  options.shared?.join(view)
  return view
}
