<script lang="ts">
  import { reloading } from './reloading.svelte'

  const { card = false, onretry }: { card?: boolean; onretry?: () => void } = $props()
</script>

<div class="unloaded" class:card role="alert">
  <p>Could not load.</p>
  <button class="orden-button is-quiet" type="button" onclick={() => (onretry ? onretry() : reloading.again())}
    >{reloading.stuck && !onretry ? 'Reload' : 'Retry'}</button
  >
</div>

<style>
  .unloaded {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-4);
  }
  .card {
    flex: none;
    flex-direction: row;
    gap: var(--space-4);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface-3);
    box-shadow: var(--shadow-lg);
    pointer-events: auto;
  }
  p {
    margin: 0;
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .card p {
    color: var(--text);
  }
</style>
