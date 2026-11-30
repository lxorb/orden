<script lang="ts">
  import { sharedWithYou } from '../../sharing/src/api'
  import { sharedEntries } from './shared-entries'
  import { SharedHost } from './shared-host.svelte'
  import { treeView } from './tree-view.svelte'

  const { tab }: { tab: { note: { shared: string | null }; shown: string } } = $props()
  const id = $derived(tab.note.shared ?? '')
  const item = $derived(sharedWithYou.rootOf(id))
  const tree = $derived(sharedWithYou.trees[id])
  const entries = $derived(item && tree ? sharedEntries(item, tree) : null)
  const host = new SharedHost(
    () => item,
    () => entries,
    true,
  )
  const Tree = $derived(treeView.shown)
</script>

<section class="folder" data-shared-folder aria-label={item?.name ?? tab.shown}>
  <h1 dir="auto">{item?.name ?? tab.shown}</h1>
  <div class="rows">
    {#if Tree && entries?.inside}<Tree tree={entries.inside} {host} />{/if}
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
