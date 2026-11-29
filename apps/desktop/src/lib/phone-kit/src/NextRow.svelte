<script lang="ts">
  import { NEXT_MARK } from './marks'

  const { label, value = '', onclick }: { label: string; value?: string; onclick: () => void } = $props()
</script>

<button type="button" class="orden-row next" {onclick}>
  <span class="orden-row-label">{label}</span>
  {#if value}<span class="orden-row-meta">{value}</span>{/if}
  <svg viewBox="0 0 13 13" aria-hidden="true"><path d={NEXT_MARK} /></svg>
</button>

<style>
  .next svg {
    flex: none;
    width: var(--touch-mark);
    height: var(--touch-mark);
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .orden-row-label {
    flex: 1;
  }
</style>
