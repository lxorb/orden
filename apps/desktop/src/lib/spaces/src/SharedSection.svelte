<script lang="ts">
  import { SharedHost } from './shared-host.svelte'
  import { treeView } from './tree-view.svelte'

  const host = new SharedHost()
  const Tree = $derived(treeView.shown)
</script>

{#if Tree && host.entries?.shared}
  <p class="orden-section" data-shared-section>Shared with you</p>
  <Tree tree={host.entries.top} {host} />
{/if}
