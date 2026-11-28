<script lang="ts">
  import type { IconNode } from 'lucide'

  const { icon, size = 'sm' }: { icon: IconNode; size?: 'sm' | 'md' } = $props()
</script>

<svg class={size} viewBox="0 0 24 24" aria-hidden="true">
  {#each icon as [tag, attrs], index (index)}
    <svelte:element this={tag} {...attrs} />
  {/each}
</svg>

<style>
  svg {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.9;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .sm {
    width: var(--icon-sm);
    height: var(--icon-sm);
  }
  .md {
    width: var(--icon-md);
    height: var(--icon-md);
    stroke-width: 1.75;
  }
</style>
