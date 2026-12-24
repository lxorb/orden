<script lang="ts">
  import { log } from '../../platform/src/api'
  import ExportTab from './ExportTab.svelte'
  import PublishTab from './PublishTab.svelte'
  import ShareTab from './ShareTab.svelte'
  import { type Tab, TABS } from './tabs'

  const {
    path,
    kind,
    tab,
    ontab,
    sheet,
    ondone,
  }: { path: string; kind: string; tab: Tab; ontab: (tab: Tab) => void; sheet: boolean; ondone: () => void } = $props()
  function logged(error: unknown) {
    log('error', `share popover failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
  }
</script>

<div
  class="popover"
  class:orden-layer={!sheet}
  class:sheet
  role={sheet ? undefined : 'dialog'}
  aria-label={sheet ? undefined : 'Share'}
>
  <div class="orden-segmented tabs" role="tablist">
    {#each Object.entries(TABS) as [id, label] (id)}
      <button
        type="button"
        role="tab"
        class:on={tab === id}
        aria-selected={tab === id}
        data-share-tab={id}
        onclick={() => ontab(id as Tab)}
      >
        {label}
      </button>
    {/each}
  </div>
  {#key tab}
    <svelte:boundary onerror={logged}>
      {#if tab === 'share'}
        <ShareTab {path} />
      {:else if tab === 'publish'}
        <PublishTab {path} {kind} />
      {:else}
        <ExportTab {path} {kind} {ondone} />
      {/if}
      {#snippet failed(_error: unknown, retry: () => void)}
        <div class="empty" role="alert">
          <span class="title">This could not be shown</span>
          <button class="orden-button" type="button" onclick={retry}>Try again</button>
        </div>
      {/snippet}
    </svelte:boundary>
  {/key}
</div>

<style>
  .popover {
    width: min(420px, calc(100vw - 32px));
    margin-top: 6px;
    padding: var(--space-2) var(--space-3) var(--space-3);
    color: var(--text);
    font-family: var(--font-ui);
    pointer-events: auto;
  }
  .popover.sheet {
    width: auto;
    margin: 0;
    padding: 0;
  }
  .tabs {
    margin: 2px 0 var(--space-3);
  }
  .popover :global(.empty) {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-3) var(--space-2);
  }
  .popover :global(.title) {
    color: var(--text-strong);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
  }
  .popover :global(.wrong) {
    margin: 0 0 var(--space-2);
    color: var(--danger);
    font-size: var(--text-sm);
  }
</style>
