<script lang="ts">
  import Ellipsis from 'lucide/dist/esm/icons/ellipsis.mjs'
  import Archive from 'lucide/dist/esm/icons/archive.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import { workspaceView } from '@orden/contracts'
  import { layerHolds, SHARED_MARK, viewport } from '../../ui-kit/src/api'
  import { BottomSheet, Portal } from '../../ui-controls/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import { views } from '../../panes/src/api'
  import { log, spaceHolding } from '../../platform/src/api'
  import { isShared, isSharedItem, LOCK_MARK, shareAsk, syncedIds } from '../../sharing/src/api'
  import Icon from './Icon.svelte'
  import { caretBack } from './focus-back'
  import NoteMenu from './NoteMenu.svelte'
  import SharePopover from './SharePopover.svelte'
  import { publishing } from './published.svelte'
  import type { Tab } from './tabs'

  const { paneId, path, kind }: { paneId: string; path: string; kind: string } = $props()
  type Open = Tab | 'menu' | null
  const page = $derived(path)
  const shutOn = (_page: string): Open => null
  let open = $derived(shutOn(page))
  const tab = $derived(open === 'menu' ? null : open)
  let typed = $state(false)
  let box = $state<HTMLElement | null>(null)
  let wide = $state(0)
  $effect(() => {
    const pane = box?.parentElement
    pane?.style.setProperty('--head-room', wide ? `calc(${wide}px + 12px + var(--corner-room))` : '0px')
    return () => pane?.style.removeProperty('--head-room')
  })
  const root = $derived(spaceHolding(workspaceView().spaces, path)?.root ?? null)
  const ids = $derived(syncedIds(path))
  const held = $derived(pageLock.state(path))
  const others = $derived((root !== null && isShared(root)) || isSharedItem(path))
  $effect(() => {
    if (ids) void publishing.look(ids)
  })
  $effect(() => {
    if (shareAsk.path !== path) return
    shareAsk.path = null
    open = 'share'
  })
  const close = () => {
    open = null
  }
  async function unlock() {
    if (await pageLock.unlock(path, { ask: true })) await caretBack(path, paneId)
  }
  function outside(event: PointerEvent) {
    if (open !== null && box && !layerHolds(box, event.target as Node)) close()
  }
  function keyed(event: KeyboardEvent) {
    if (event.key !== 'Escape' || open === null) return
    event.stopPropagation()
    if (open === 'menu') void caretBack(path, paneId, typed)
    close()
  }
  function logged(error: unknown) {
    log('error', `note menu failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
  }
</script>

<svelte:window onpointerdowncapture={outside} onkeydowncapture={keyed} />

{#snippet popover(shown: Tab, sheet: boolean)}
  <SharePopover {path} {kind} tab={shown} ontab={(next: Tab) => (open = next)} {sheet} ondone={close} />
{/snippet}

<div class="note-head" bind:this={box} data-note-head>
  <div class="row" bind:offsetWidth={wide}>
    {#if held}
      <button
        class="chip"
        type="button"
        title={held === 'locked' ? 'Unlock' : 'Unarchive'}
        onclick={() => void unlock()}
      >
        <Icon icon={held === 'locked' ? LOCK_MARK : Archive} />{held === 'locked' ? 'Locked' : 'Archived'}
      </button>
    {/if}
    {#if publishing.of(ids?.note).published}
      <button class="chip" type="button" onclick={() => (open = open === 'publish' ? null : 'publish')}>
        <Icon icon={Globe} />Published
      </button>
    {/if}
    <button
      class="act"
      data-opened={tab ? '' : undefined}
      type="button"
      aria-haspopup="dialog"
      aria-expanded={tab !== null}
      onclick={() => (open = tab ? null : 'share')}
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
      onpointerdown={() => (typed = views.of(paneId)?.hasFocus ?? false)}
      onclick={() => (open = open === 'menu' ? null : 'menu')}
    >
      <Icon icon={Ellipsis} />
    </button>
  </div>
  {#if open === 'menu'}
    <svelte:boundary onerror={logged}>
      <NoteMenu {paneId} path={page} {kind} {typed} onclose={close} />
      {#snippet failed(_error: unknown, retry: () => void)}
        <div class="orden-layer broken" role="alert">
          <span>This could not be shown</span>
          <button class="orden-button" type="button" onclick={retry}>Try again</button>
        </div>
      {/snippet}
    </svelte:boundary>
  {/if}
  {#if viewport.device === 'phone'}
    <Portal>
      <BottomSheet open={tab !== null} label="Share" onclose={close}>
        {@render popover(tab ?? 'share', true)}
      </BottomSheet>
    </Portal>
  {:else if tab}
    {@render popover(tab, false)}
  {/if}
</div>

<style>
  .note-head {
    position: absolute;
    top: 6px;
    inset-inline-end: calc(var(--space-3) + var(--corner-room));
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
