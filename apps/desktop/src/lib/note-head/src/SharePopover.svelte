<script lang="ts">
  import ExportTab from './ExportTab.svelte'
  import PublishTab from './PublishTab.svelte'
  import ShareTab from './ShareTab.svelte'

  type Tab = 'share' | 'publish' | 'export'
  const { path, kind, tab, ontab }: { path: string; kind: string; tab: Tab; ontab: (tab: Tab) => void } = $props()
  const TABS: readonly [Tab, string][] = [
    ['share', 'Share'],
    ['publish', 'Publish'],
    ['export', 'Export'],
  ]
</script>

<div class="orden-layer popover" role="dialog" aria-label="Share">
  <div class="orden-segmented tabs" role="tablist">
    {#each TABS as [id, label] (id)}
      <button type="button" role="tab" class:on={tab === id} aria-selected={tab === id} onclick={() => ontab(id)}>
        {label}
      </button>
    {/each}
  </div>
  {#if tab === 'share'}
    <ShareTab {path} />
  {:else if tab === 'publish'}
    <PublishTab {path} {kind} />
  {:else}
    <ExportTab {path} {kind} />
  {/if}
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
  .tabs {
    margin: 2px 0 var(--space-3);
  }
</style>
