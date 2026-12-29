<script lang="ts">
  import { log } from '../../platform/src/api'
  import { Segmented } from '../../ui-controls/src/api'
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
  class="share"
  class:orden-layer={!sheet}
  class:bare={sheet}
  role={sheet ? undefined : 'dialog'}
  aria-label={sheet ? undefined : 'Share'}
>
  <div class="tabs">
    <Segmented
      tabs
      still
      options={(Object.keys(TABS) as Tab[]).map((value) => ({ value, label: TABS[value] }))}
      value={tab}
      data="data-share-tab"
      onpick={ontab}
    />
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
  .share {
    width: min(420px, calc(100vw - 32px));
    margin-top: var(--space-and-half);
    padding: var(--space-2) var(--space-3) var(--space-3);
    color: var(--text);
    font-family: var(--font-ui);
    pointer-events: auto;
  }
  .share.bare {
    width: auto;
    margin: 0;
    padding: 0;
  }
  .tabs {
    margin: var(--space-half) 0 var(--space-3);
  }
  .share :global(.empty) {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-3) var(--space-2);
  }
  .share :global(.title) {
    color: var(--text-strong);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
  }
  .share :global(.wrong) {
    margin: 0 0 var(--space-2);
    color: var(--danger);
    font-size: var(--text-sm);
  }
</style>
