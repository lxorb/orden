<script lang="ts">
  import { localNumber } from '../../platform/src/api'

  const {
    count,
    most = 99,
    corner = false,
    red = false,
  }: { count: number; most?: number; corner?: boolean; red?: boolean } = $props()
</script>

{#if count > 0}
  <span class="count" class:corner class:red>{count > most ? `${localNumber(most)}+` : localNumber(count)}</span>
{/if}

<style>
  .count {
    --tall: 18px;
    min-width: var(--tall);
    padding: 0 var(--space-1);
    border-radius: var(--radius-pill);
    background: var(--accent);
    color: var(--accent-ink);
    font: var(--weight-strong) var(--text-xs) / var(--tall) var(--font-ui);
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .red {
    background: var(--danger);
    color: var(--bg);
  }
  .corner {
    --tall: 13px;
    position: absolute;
    top: 1px;
    inset-inline-end: 1px;
    padding: 0 var(--space-1);
    font-size: 9px;
  }
</style>
