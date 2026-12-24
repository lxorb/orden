<script lang="ts">
  import type { Snippet } from 'svelte'

  const { title, children }: { title?: string; children: Snippet } = $props()
</script>

{#if title}<h3 class="orden-section">{title}</h3>{/if}
<div class="pass-stack is-divided">
  {@render children()}
</div>

<style>
  .orden-section {
    margin: var(--space-2) 0 0;
  }
</style>
