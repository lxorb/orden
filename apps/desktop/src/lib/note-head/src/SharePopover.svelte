<script lang="ts">
  import { log } from '../../platform/src/api'
  import ExportTab from './ExportTab.svelte'
  import PublishTab from './PublishTab.svelte'
  import ShareTab from './ShareTab.svelte'

  type Tab = 'share' | 'publish' | 'export'
  const {
    path,
    kind,
    tab,
    ontab,
    sheet = false,
    ondone,
  }: { path: string; kind: string; tab: Tab; ontab: (tab: Tab) => void; sheet?: boolean; ondone: () => void } = $props()
  const TABS: readonly [Tab, string][] = [
    ['share', 'Share'],
    ['publish', 'Publish'],
    ['export', 'Export'],
  ]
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
    {#each TABS as [id, label] (id)}
      <button
        type="button"
        role="tab"
        class:on={tab === id}
        aria-selected={tab === id}
        data-share-tab={id}
        onclick={() => ontab(id)}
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
        <div class="broken" role="alert">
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
  .broken {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-3) var(--space-2);
  }
  .title {
    color: var(--text-strong);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
  }
</style>
