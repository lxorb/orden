<script lang="ts">
  import type { IconNode } from 'lucide'
  import { SHARED_MARK } from './icons'

  const { label = 'Shared', icon = SHARED_MARK }: { label?: string; icon?: IconNode } = $props()
</script>

<span class="shared" title={label} aria-label={label} role="img">
  <svg class="orden-stroked" viewBox="0 0 24 24" aria-hidden="true">
    {#each icon as [tag, attrs], index (index)}
      <svelte:element this={tag} {...attrs} />
    {/each}
  </svg>
</span>

<style>
  .shared {
    flex: none;
    display: grid;
    place-items: center;
    margin-inline-start: var(--space-1);
    color: var(--muted);
  }
  svg {
    display: block;
    width: var(--icon-sm);
    height: var(--icon-sm);
    stroke-width: 1.9;
  }
</style>
