<script lang="ts">
  import type { Into } from '@orden/contracts'
  import { untrack } from 'svelte'
  import { basesOn } from '../../gates/src/api'
  import { kitFor } from './kit'
  import { LiveView } from './live.svelte'
  import { fenceSource, fileSource, rowAt } from './source'
  import ViewFrame from './ViewFrame.svelte'

  const {
    code = null,
    file = null,
    view,
    from,
    title,
    onwords,
  }: {
    code?: string | null
    file?: string | null
    view?: string | undefined
    from: Into
    title: string
    onwords?: ((code: string) => void) | undefined
  } = $props()
  const made = untrack(() => {
    const source = file !== null ? fileSource(file, view, () => rowAt(from)) : fenceSource(code ?? '', from, onwords)
    const live = new LiveView(source)
    return { live, kit: kitFor(live, file, true) }
  })
  $effect(() => {
    if (basesOn()) return untrack(() => made.live.start())
  })
</script>

{#if basesOn()}
  <div class="base-block">
    <ViewFrame kit={made.kit} {title} />
  </div>
{/if}

<style>
  .base-block {
    margin: var(--space-2) 0;
    font-size: var(--text-row);
    white-space: normal;
  }
</style>
