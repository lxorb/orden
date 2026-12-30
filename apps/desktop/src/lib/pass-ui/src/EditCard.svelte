<script lang="ts">
  import type { Snippet } from 'svelte'

  const { title, children }: { title?: string; children: Snippet } = $props()
</script>

{#if title}<h3>{title}</h3>{/if}
<div class="orden-box">
  {@render children()}
</div>
