<script module lang="ts">
  const moved = new WeakMap<EditorView, () => void>()
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  import { searching } from '@orden/contracts'
  import {
    caretLine,
    createEditor,
    documentOf,
    type EditorView,
    type FindAsk,
    foldLines,
    keptCoverEffect,
    noteIndexEffect,
    placeAt,
    type PreviewNote,
    setReadOnlyMode,
    setSourceMode,
    spotOf,
    type StateOptions,
    topLine,
    toSpot,
    trustedMarkupEffect,
  } from '@orden/editor'
  import { pickedLink } from '../../link-format/src/api'
  import { links, notePicture } from '../../link-index/src/api'
  import { withPeople } from '../../mentions/src/api'
  import { foldsKeyboard, type Handoff, type Parked } from './editor-states'
  import { headOf } from './head-mount'
  import { firstScreen } from '../../first-screen/src/api'
  import { isRemote, mark, onceAFrame, onPicturesMoved, pictureNote, tabRoom } from '../../platform/src/api'
  import { modes } from '../../modes/src/api'
  import {
    carriedIntoNotes,
    hear,
    leaveField,
    type OverlayScrollbar,
    overlayScrollbar,
    viewport,
  } from '../../ui-kit/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { pastesMarkup, placeOf, sharedWithYou, trustsHtmlIn } from '../../sharing/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import type { WordsTab } from '../../documents/src/api'
  import {
    fileInto,
    followHref,
    followNote,
    keptCoverOf,
    setCoverPosition,
    storing,
    workspace,
  } from '../../workspace/src/api'

  const {
    tab,
    shown,
    focused,
    parked,
    handoff,
    onview,
    onselection,
    onfind,
    onfindslow,
  }: {
    tab: WordsTab
    shown: boolean
    focused: boolean
    parked: Parked<WordsTab>
    handoff: Handoff
    onview: (view: EditorView | undefined) => void
    onselection: (view: EditorView) => void
    onfind: (ask: FindAsk) => void
    onfindslow: (view: EditorView) => void
  } = $props()
  const rise = firstScreen.rise()
  const noteAt = $derived(placeOf(tab.note))
  const index = $derived(withPeople(links.index(noteAt), workspace.rootAround(noteAt)))
  const editable = $derived(pageLock.editable(tab.note))
  const trusted = $derived(trustsHtmlIn(tab.note))
  const cover = $derived(keptCoverOf(tab.path))
  let host: HTMLDivElement
  let view = $state.raw<EditorView>()
  let bar: OverlayScrollbar | undefined
  async function previewCard(into: HTMLElement, note: PreviewNote): Promise<(() => void) | null> {
    if (workspace.activeSpace?.root === undefined) return null
    const from = noteAt
    const { mountPreview } = await import('./preview-card.svelte')
    return mountPreview(into, note, from)
  }
  function resolveImage(src: string, wikilink = false): string {
    const { shared } = tab.note
    const theirs = shared !== null && !isRemote(src) ? sharedWithYou.picture(shared, src, wikilink) : null
    return theirs ?? notePicture(src, noteAt, tab.drawn, wikilink)
  }
  const options = (): StateOptions => ({
    imageNotes: { note: pictureNote, heard: onPicturesMoved },
    shared: tab.note.live,
    readOnly: !editable,
    selection: { anchor: tab.cursor ?? 0 },
    folds: tab.folds ?? [],
    onImage: (file) => fileInto(file, tab),
    whileStoring: (store) => storing(tab.note, store),
    resolveImage,
    openLink: followHref,
    onSelection: chose,
    notes: index,
    openNote: (jump, press) => followNote(jump, press, noteAt),
    openTag: (tag) => searching()?.show(`tag:${tag}`),
    nameBlock: (path, line) => links.nameBlock(path, line, noteAt),
    writeLink: pickedLink,
    carriedNotes: (transfer) => workspace.carriedNotes(transfer),
    carriedFiles: carriedIntoNotes,
    onFind: onfind,
    onFindSlow: onfindslow,
    shortcuts: shortcuts.forEditor,
    trustedMarkup: trusted,
    cover,
    moveCover: (position) => {
      if (tab.path) setCoverPosition(tab.path, position)
    },
    editPreview: previewCard,
    title: (place, made) => headOf(place, tab, made),
    coveredBelow: () => viewport.covered,
  })
  function chose(on: EditorView) {
    moved.get(on)?.()
    onselection(on)
  }
  $effect(() => {
    const { note } = tab
    return untrack(() => built(note))
  })
  function built(note: WordsTab['note']) {
    const made = parked.resume(tab, host) ?? createEditor({ parent: host, ...options() })
    tabRoom(made.dom, () => shown)
    mark('editor built')
    modes.shows(made, tab, () => workspace.scheduleSession())
    modes.apply(made)
    shortcuts.apply(made)
    bar = overlayScrollbar(made.scrollDOM, made.dom)
    const unfold = viewport.touch ? foldsKeyboard(made) : null
    const unheard = hear(made.scrollDOM, { scroll: () => moved.get(made)?.() }, { passive: true })
    made.contentDOM.setAttribute('aria-label', 'The note')
    view = made
    onview(made)
    return () =>
      leave(made, () => {
        unfold?.()
        unheard()
        parked.park(tab, note, made)
        modes.forget(made)
        shortcuts.forget(made)
        bar?.stop()
        made.destroy()
        view = undefined
        onview(undefined)
      })
  }
  function leave(from: EditorView, go: () => void) {
    const had = from.hasFocus
    leaveField(from.dom)
    go()
    if (had) handoff.left()
  }
  $effect(() => {
    const current = view
    if (current && shown) return untrack(() => came(current, host))
  })
  function came(current: EditorView, into: HTMLElement) {
    if (__DRIVEABLE__) Object.assign(window, { orden: current })
    if (!current.dom.parentNode) {
      into.append(current.dom)
      current.requestMeasure()
    }
    place(current)
    bar?.redraw()
    if (focused) onselection(current)
    handoff.came(current)
    const soon = onceAFrame(() => remember(current))
    const placed = requestAnimationFrame(() => moved.set(current, soon))
    return () => {
      cancelAnimationFrame(placed)
      soon.cancel()
      moved.delete(current)
      leave(current, () => current.dom.remove())
    }
  }
  function place(current: EditorView) {
    const effects = tab.anchor === undefined ? null : placeAt(tab.anchor)
    if (tab.spot) toSpot(current, tab.spot)
    else if (effects) current.dispatch({ effects })
    else if (tab.scroll) current.scrollDOM.scrollTop = tab.scroll
  }
  function remember(current: EditorView) {
    if (current.scrollDOM.clientHeight === 0 || documentOf(current) !== tab.note.live) return
    tab.spot = spotOf(current)
    const { state } = current
    workspace.noteView(
      tab.id,
      state.selection.main.head,
      current.scrollDOM.scrollTop,
      topLine(current),
      caretLine(current),
      foldLines(state),
    )
  }
  $effect(() => {
    if (!view) return
    setReadOnlyMode(view, !editable)
    setSourceMode(view, tab.source && editable)
  })
  $effect(() => {
    const current = view
    const effects = [noteIndexEffect(index), trustedMarkupEffect(trusted), keptCoverEffect(cover)]
    untrack(() => current?.dispatch({ effects }))
  })
  $effect(() => {
    if (focused) view?.contentDOM.setAttribute('id', 'write')
    else view?.contentDOM.removeAttribute('id')
  })
</script>

<div
  class="surface"
  class:rise
  bind:this={host}
  onpastecapture={(event: ClipboardEvent) => {
    const carried = event.clipboardData
    if (carried && pastesMarkup([...carried.types], carried.getData('text/plain'))) {
      tab.note.pasted = true
    }
  }}
></div>

<style>
  .surface {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .rise {
    animation: rise var(--dur-slow) var(--ease-out);
  }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(5px);
    }
  }
</style>
