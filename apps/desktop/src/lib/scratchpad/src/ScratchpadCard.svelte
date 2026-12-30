<script module lang="ts">
  let caret: number | null = null
</script>

<script lang="ts">
  import { HERE, unawaited } from '@orden/contracts'
  import { createEditor, EditorView, flushTableEdits, letGo, setNoteIndex } from '@orden/editor'
  import { onDestroy, onMount } from 'svelte'
  import { followHref, followNoteFrom, unread, workspace } from '../../workspace/src/api'
  import { pickedLink } from '../../link-format/src/api'
  import { links } from '../../link-index/src/api'
  import { modes } from '../../modes/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { scratchpad } from './pad'
  import { closeScratchpad, type Held, padRoot, padTab, shown, WIDTH } from './is.svelte'
  import { drags, type Grip, viewport } from '../../ui-kit/src/api'
  import { adrift, pressedThrough } from '../../ui-controls/src/api'

  const { docked = false }: { docked?: boolean } = $props()
  const NARROWEST = 240
  const WIDEST = 560
  const fit = (width: number) => Math.round(Math.min(WIDEST, Math.max(NARROWEST, width)))
  let host: HTMLDivElement
  let view = $state<EditorView | null>(null)
  let path: string | null = null
  let resizing = $state(false)
  let release: (() => void) | null = null
  let away = false
  function closed() {
    if (shown.view === view) shown.view = shown.card = null
    if (view) {
      flushTableEdits()
      caret = view.state.selection.main.head
      modes.forget(view)
      letGo(view)
      shown.calling ||= view.hasFocus
      view.destroy()
      view = null
    }
    release?.()
    release = null
  }
  async function opened(): Promise<void> {
    const root = padRoot()
    const at = await scratchpad.where()
    const held = await workspace.glance(at)
    if (away || padRoot() !== root) {
      held?.release()
      return away ? undefined : opened()
    }
    if (!held) {
      shown.hide()
      unawaited(unread.there(at))
      return
    }
    turn(held, at)
  }
  function turn(held: Held, at: string) {
    closed()
    path = at
    release = held.release
    const { live } = held.note
    const made = createEditor({
      parent: host,
      shared: live,
      selection: caret === null ? 'end' : { anchor: caret },
      notes: links.index(HERE),
      openNote: followNoteFrom(path),
      openLink: followHref,
      writeLink: pickedLink,
      shortcuts: shortcuts.forEditor,
      trustedMarkup: false,
    })
    modes.apply(made)
    view = made
    shown.view = made
    shown.card = { path, turn }
  }
  onMount(() => void opened())
  onDestroy(() => {
    away = true
    closed()
  })
  $effect(() => {
    const index = links.index(HERE)
    if (view) setNoteIndex(view, index)
  })
  $effect(() => {
    if (padTab()) closeScratchpad()
  })
  $effect(() => {
    if (!shown.calling || !view) return
    shown.calling = false
    const at = document.activeElement
    if (at instanceof HTMLElement && !host.contains(at) && !adrift(at) && !pressedThrough(at)) {
      shown.from = at
    }
    view.focus()
    const line = scratchpad.line
    scratchpad.line = null
    if (line === null) return
    const target = view.state.doc.line(Math.min(line + 1, view.state.doc.lines))
    view.dispatch({
      selection: { anchor: target.from },
      effects: EditorView.scrollIntoView(target.from, { y: 'center' }),
    })
  })
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    closeScratchpad()
  }
  const edge: Grip = {
    cursor: 'col-resize',
    lift(down) {
      down.preventDefault()
      const was = shown.width
      resizing = true
      const drop = () => {
        resizing = false
      }
      return {
        move: (to) => shown.resize(fit(was - (to.clientX - down.clientX))),
        drop,
        undone() {
          shown.resize(was)
          drop()
        },
      }
    },
  }
  function onEdgeKey(event: KeyboardEvent) {
    const step = { ArrowLeft: 16, ArrowRight: -16 }[event.key]
    if (step === undefined) return
    event.preventDefault()
    shown.resize(fit(shown.width + step))
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="card" class:resizing class:docked data-scratchpad-card data-covers onkeydown={onKey}>
  {#if !viewport.touch && !docked}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="orden-edge edge"
      role="separator"
      aria-orientation="vertical"
      aria-label="Panel width"
      aria-valuemin={NARROWEST}
      aria-valuemax={WIDEST}
      aria-valuenow={shown.width}
      tabindex="0"
      title="Drag to resize"
      use:drags={edge}
      ondblclick={() => shown.resize(WIDTH)}
      onkeydown={onEdgeKey}
    ></div>
  {/if}
  <div class="host" bind:this={host}></div>
</div>

<style>
  :global([data-scratchpad]) {
    max-width: 60%;
  }
  :global(:is([data-drawer], [data-narrow]) [data-scratchpad]) {
    position: absolute;
    inset-block: 0;
    inset-inline-end: 0;
    z-index: var(--z-lifted);
    max-width: 100%;
  }
  :global(html:not([data-device='desktop']) [data-scratchpad]) {
    position: absolute;
    inset: 0;
    z-index: var(--z-lifted);
    max-width: none;
  }
  :global(html:not([data-device='desktop']) [data-scratchpad]) .card {
    width: 100%;
    margin: 0;
    border: none;
    border-radius: 0;
  }
  :global([data-scratchpad]:is(.moving, .coming)) .card {
    min-width: calc(var(--pad-width) - 2 * var(--space-2));
  }
  .card {
    position: relative;
    flex: none;
    width: calc(100% - 2 * var(--space-2));
    margin: var(--space-2);
    display: flex;
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--card-edge);
    border-radius: var(--card-radius);
    background: var(--bg);
  }
  .card.docked {
    width: 100%;
    height: 100%;
    margin: 0;
  }
  .host {
    flex: 1;
    min-width: 0;
    display: flex;
  }
  .host :global(.cm-editor) {
    flex: 1;
    min-width: 0;
    background: none;
  }
  :global(html[data-device='desktop']) .host :global(#write) {
    --table-edge: var(--space-4);
    padding: var(--space-4) var(--table-edge) var(--space-7);
  }
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
    inset-inline-start: 0;
    width: 6px;
    z-index: var(--z-lifted);
    cursor: col-resize;
  }
  .edge::after {
    content: '';
    position: absolute;
    top: var(--radius-md);
    bottom: var(--radius-md);
    inset-inline-start: 0;
    width: 2px;
    background: transparent;
    transition: background var(--dur-fast) var(--ease-out);
  }
  .resizing .edge::after {
    background: var(--accent);
  }
</style>
