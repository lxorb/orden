<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements'
  import { NEXT_MARK } from './marks'

  const { label, value = '', ...rest }: { label: string; value?: string } & HTMLButtonAttributes = $props()
</script>

<button type="button" class="orden-row" {...rest}>
  <span class="orden-row-label">{label}</span>
  {#if value}<span class="orden-row-meta">{value}</span>{/if}
  <svg class="orden-next" viewBox="0 0 13 13" aria-hidden="true"><path d={NEXT_MARK} /></svg>
</button>

<style>
  .orden-row-label {
    flex: 1;
  }
</style>
