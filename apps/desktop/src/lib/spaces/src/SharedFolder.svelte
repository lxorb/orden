<script lang="ts">
  import { sharedName } from '../../sharing/src/api'
  import { SharedHost } from './shared-host.svelte'
  import { treeView } from './tree-view.svelte'

  const { tab }: { tab: { note: { shared: string | null }; shown: string } } = $props()
  const host = new SharedHost({ about: () => tab.note.shared, every: true })
  const name = $derived(host.item ? sharedName(host.item) : tab.shown)
  const Tree = $derived(treeView.shown)
</script>

<section class="folder" data-shared-folder aria-label={name}>
  <h1 dir="auto">{name}</h1>
  <div class="rows">
    {#if Tree && host.entries?.inside}<Tree tree={host.entries.inside} {host} />{/if}
  </div>
</section>

<style>
  .folder {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: calc(var(--space-6) + var(--corner-row)) var(--space-4) var(--space-6);
  }
  h1,
  .rows {
    max-width: var(--measure);
    margin-inline: auto;
  }
  h1 {
    margin-block: 0 var(--space-4);
    font-size: var(--text-2xl, 2rem);
  }
</style>
