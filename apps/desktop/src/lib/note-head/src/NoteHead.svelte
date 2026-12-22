<script lang="ts">
  import Ellipsis from 'lucide/dist/esm/icons/ellipsis.mjs'
  import Archive from 'lucide/dist/esm/icons/archive.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import { workspaceView } from '@orden/contracts'
  import { layerHolds, portal, SHARED_MARK, viewport } from '../../ui-kit/src/api'
  import { BottomSheet } from '../../ui-controls/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import { log, spaceHolding } from '../../platform/src/api'
  import { isShared, isSharedItem, LOCK_MARK, shareAsk, syncedIds } from '../../sharing/src/api'
  import Icon from './Icon.svelte'
  import { menuLeft, typedIn, unlockKeeping } from './focus-back'
  import NoteMenu from './NoteMenu.svelte'
  import SharePopover from './SharePopover.svelte'
  import { publishing } from './published.svelte'

  const { paneId, path, kind }: { paneId: string; path: string; kind: string } = $props()
  type Open = 'share' | 'publish' | 'export' | 'menu' | null
  let open = $state<Open>(null)
  let typed = $state(false)
  let box = $state<HTMLElement | null>(null)
  let wide = $state(0)
  $effect(() => {
    const pane = box?.parentElement
    pane?.style.setProperty('--head-room', wide ? `calc(${wide}px + 12px + var(--corner-room))` : '0px')
    return () => pane?.style.removeProperty('--head-room')
  })
  const phone = $derived(viewport.device === 'phone')
  const root = $derived(spaceHolding(workspaceView().spaces, path)?.root ?? null)
  const ids = $derived(syncedIds(path))
  const published = $derived(ids ? publishing.of(ids.note) : null)
  const held = $derived(pageLock.state(path))
  const others = $derived((root !== null && isShared(root)) || isSharedItem(path))
  $effect(() => {
    if (ids) void publishing.look(ids.space, ids.note)
  })
  let was = path
  $effect(() => {
    if (path === was) return
    was = path
    open = null
  })
  function pick(tab: 'share' | 'publish' | 'export') {
    open = tab
  }
  $effect(() => {
    if (shareAsk.path !== path) return
    shareAsk.path = null
    open = 'share'
  })
  function toggleShare() {
    open = open !== null && open !== 'menu' ? null : 'share'
  }
  function toggleMenu() {
    open = open === 'menu' ? null : 'menu'
  }
  function outside(event: PointerEvent) {
    if (open !== null && box && !layerHolds(box, event.target as Node)) open = null
  }
  function logged(error: unknown) {
    log('error', `note head failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
  }
  function keyed(event: KeyboardEvent) {
    if (event.key === 'Escape' && open !== null) {
      event.stopPropagation()
      if (open === 'menu') menuLeft(path, paneId, typed)
      open = null
    }
  }
</script>

<svelte:window onpointerdowncapture={outside} onkeydowncapture={keyed} />

<div class="note-head" bind:this={box} data-note-head>
  <div class="row" bind:offsetWidth={wide}>
    {#if held}
      <button
        class="chip"
        type="button"
        title={held === 'locked' ? 'Unlock' : 'Unarchive'}
        onclick={() => void unlockKeeping(path, paneId, { ask: true })}
      >
        <Icon icon={held === 'locked' ? LOCK_MARK : Archive} />{held === 'locked' ? 'Locked' : 'Archived'}
      </button>
    {/if}
    {#if published}
      <button class="chip" type="button" onclick={() => (open = open === 'publish' ? null : 'publish')}>
        <Icon icon={Globe} />Published
      </button>
    {/if}
    <button
      class="act"
      data-opened={open !== null && open !== 'menu' ? '' : undefined}
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open !== null && open !== 'menu'}
      onclick={toggleShare}
    >
      <Icon icon={others ? SHARED_MARK : LOCK_MARK} />Share
    </button>
    <button
      class="act icon"
      data-opened={open === 'menu' ? '' : undefined}
      type="button"
      title="More"
      aria-label="More"
      aria-haspopup="menu"
      aria-expanded={open === 'menu'}
      onpointerdown={() => (typed = typedIn(paneId))}
      onclick={toggleMenu}
    >
      <Icon icon={Ellipsis} />
    </button>
  </div>
  {#if open === 'menu'}
    <svelte:boundary onerror={logged} {failed}>
      <NoteMenu {paneId} {path} {kind} {typed} onclose={() => (open = null)} />
    </svelte:boundary>
  {:else if open !== null && !phone}
    <svelte:boundary onerror={logged} {failed}>
      <SharePopover {path} {kind} tab={open} ontab={pick} ondone={() => (open = null)} />
    </svelte:boundary>
  {/if}
  {#if phone}
    <div use:portal>
      <BottomSheet open={open !== null && open !== 'menu'} label="Share" onclose={() => (open = null)}>
        <svelte:boundary onerror={logged} {failed}>
          <SharePopover
            {path}
            {kind}
            tab={open === null || open === 'menu' ? 'share' : open}
            ontab={pick}
            sheet
            ondone={() => (open = null)}
          />
        </svelte:boundary>
      </BottomSheet>
    </div>
  {/if}
</div>

{#snippet failed(_error: unknown, retry: () => void)}
  <div class="orden-layer broken" role="alert">
    <span>This could not be shown</span>
    <button class="orden-button" type="button" onclick={retry}>Try again</button>
  </div>
{/snippet}

<style>
  .note-head {
    position: absolute;
    top: 6px;
    inset-inline-end: calc(12px + var(--corner-room));
    z-index: var(--z-raised);
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    pointer-events: none;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 2px;
    pointer-events: auto;
  }
  .act,
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 9px;
    border: none;
    border-radius: var(--radius-row);
    background: none;
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    font-weight: var(--weight-row);
    cursor: default;
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .broken {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin-top: 6px;
    padding: var(--space-2) var(--space-3);
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    pointer-events: auto;
  }
  .chip {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .act.icon {
    width: 28px;
    padding: 0;
    justify-content: center;
  }
  @media (hover: hover) {
    .act:hover,
    .chip:hover {
      background: var(--surface-hover);
      color: var(--text-strong);
    }
  }
  :global([data-touch]) .chip {
    height: var(--touch-target);
    min-width: var(--touch-target);
  }
  :global([data-touch]) .act {
    display: none;
  }
</style>
