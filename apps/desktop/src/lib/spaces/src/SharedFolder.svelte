<script lang="ts">
  import { SharedHost } from './shared-host.svelte'
  import { treeView } from './tree-view.svelte'

  const { tab }: { tab: { note: { shared: string | null }; shown: string } } = $props()
  const host = new SharedHost({ about: () => tab.note.shared, every: true })
  const name = $derived(host.item?.name ?? tab.shown)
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
    padding: var(--space-6) var(--space-4);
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
