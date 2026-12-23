<script lang="ts">
  import type { Thread } from '../../../ai-providers/src/api'
  import { forkAt, switchBranch } from '../chat-parts'
  import type { ReviewPanel } from '../chat-parts'
  import { BACK } from '../paths'
  import Tool from '../Tool.svelte'

  const { thread, turn, panel }: { thread: Thread; turn: string; panel: ReviewPanel } = $props()
  const fork = $derived(forkAt(thread, turn))
  function step(by: number) {
    if (switchBranch(thread, turn, by)) panel.touched(thread)
  }
</script>

{#if fork}
  <span class="branches">
    <Tool label="Previous" path={BACK} small disabled={fork.at === 0} onpress={() => step(-1)} />
    <span class="count">{fork.at + 1}/{fork.count}</span>
    <Tool
      label="Next"
      path="M5 3.2l3.3 3.3L5 9.8"
      small
      disabled={fork.at === fork.count - 1}
      onpress={() => step(1)}
    />
  </span>
{/if}

<style>
  .branches {
    display: inline-flex;
    align-items: center;
    color: var(--muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
</style>
