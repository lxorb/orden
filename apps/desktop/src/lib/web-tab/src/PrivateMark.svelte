<script lang="ts">
  import HatGlasses from 'lucide/dist/esm/icons/hat-glasses.mjs'
  import { dur, fade } from '../../platform/src/api'

  const { large = false }: { large?: boolean } = $props()
</script>

<span class="private" class:large role="img" aria-label="Private" data-tip transition:fade={{ duration: dur(140) }}>
  <svg class="orden-stroked" viewBox="0 0 24 24" aria-hidden="true">
    {#each HatGlasses as [tag, attrs], at (at)}
      <svelte:element this={tag} {...attrs} />
    {/each}
  </svg>
</span>

<style>
  .private {
    flex: none;
    display: grid;
    opacity: 0.8;
  }
  svg {
    width: var(--icon-sm);
    height: var(--icon-sm);
    stroke-width: 2;
  }
  .large svg {
    width: var(--icon-md);
    height: var(--icon-md);
    stroke-width: 1.6;
  }
</style>
