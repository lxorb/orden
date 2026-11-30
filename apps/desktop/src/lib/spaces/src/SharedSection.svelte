<script lang="ts">
  import { sharedWithYou } from '../../sharing/src/api'
  import { workspace } from '../../workspace/src/api'
  import { sharedEntries } from './shared-entries'
  import { SharedHost } from './shared-host.svelte'
  import { treeView } from './tree-view.svelte'

  const current = $derived(workspace.active?.note.shared ?? null)
  const root = $derived(current ? sharedWithYou.rootOf(current) : null)
  const tree = $derived(root ? sharedWithYou.trees[root.id] : undefined)
  const entries = $derived(root && tree ? sharedEntries(root, tree) : null)
  const host = new SharedHost(
    () => root,
    () => entries,
  )
  const Tree = $derived(treeView.shown)
</script>

{#if Tree && entries?.shared}
  <p class="orden-section" data-shared-section>Shared with you</p>
  <Tree tree={entries.top} {host} />
{/if}
