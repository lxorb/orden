<script lang="ts">
  import { fly } from '../../../platform/src/api'
  import type { Thread } from '../../../ai-providers/src/api'
  import { rise } from '../motion'
  import Rewind from './Rewind.svelte'
  import { review, type ReviewPanel } from '../chat-parts'

  const { thread, focused, panel }: { thread: Thread; focused: boolean; panel: ReviewPanel } = $props()
  const sheet = $derived(review.sheet?.thread.id === thread.id ? review.sheet : null)
  const redo = $derived(review.canRedo(thread))
</script>

{#if sheet}
  <Rewind {sheet} {focused} />
{:else if redo}
  <div class="redo" transition:fly={rise()}>
    <button class="orden-chip is-quiet" onclick={() => void review.putBack(thread, panel)}>Redo</button>
  </div>
{/if}

<style>
  .redo {
    display: flex;
    justify-content: flex-end;
  }
</style>
