<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements'
  import { TICK_MARK } from './marks'

  const { label, on, ...rest }: { label: string; on: boolean } & HTMLButtonAttributes = $props()
</script>

<button type="button" role="radio" class="orden-row pick" aria-checked={on} {...rest}>
  <span class="words">{label}</span>
  {#if on}<svg viewBox="0 0 13 13" aria-hidden="true"><path d={TICK_MARK} /></svg>{/if}
</button>

<style>
  .pick {
    justify-content: space-between;
  }
  .words {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .pick svg {
    flex: none;
    width: var(--touch-mark);
    height: var(--touch-mark);
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
