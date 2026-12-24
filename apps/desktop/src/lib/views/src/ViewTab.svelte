<script lang="ts">
  import { untrack } from 'svelte'
  import type { Tab } from '../../documents/src/api'
  import { kitFor } from './kit'
  import { LiveView } from './live.svelte'
  import { fileSource } from './source'
  import { readViewSpec } from '../../tab-kinds/src/api'
  import ViewFrame from './ViewFrame.svelte'

  const { tab, focused }: { tab: Tab; focused: boolean } = $props()
  const view = $derived(readViewSpec(tab.doc)?.view)
  const made = $derived.by(() => {
    const shown = view
    return untrack(() => {
      const live = new LiveView(fileSource(tab.path ?? '', shown))
      return { live, kit: kitFor(live, tab.path, false) }
    })
  })
  $effect(() => {
    const now = made
    return untrack(() => now.live.start())
  })
</script>

<div class="view-tab" data-region="editor">
  {#key made}
    <ViewFrame kit={made.kit} title={tab.shown} {focused} />
  {/key}
</div>

<style>
  .view-tab {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
  }
</style>
