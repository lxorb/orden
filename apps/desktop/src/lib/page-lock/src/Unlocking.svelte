<script lang="ts">
  import { LOCK_MARK } from '../../sharing/src/api'
  import { UNARCHIVE_MARK } from '../../ui-kit/src/api'
  import { pageLock, type PageState } from './page-lock'

  const { path, state }: { path: string; state: Exclude<PageState, null> } = $props()
  const label = $derived(state === 'archived' ? 'Unarchive' : 'Unlock')
</script>

<div class="unlocking">
  <button type="button" class="unlock" onclick={() => void pageLock.unlock(path, { ask: true })}>
    {#if state === 'archived'}
      <svg viewBox="0 0 13 13" aria-hidden="true"><path d={UNARCHIVE_MARK} /></svg>
    {:else}
      <svg viewBox="0 0 24 24" aria-hidden="true" class="wide">
        {#each LOCK_MARK as [tag, attrs], index (index)}
          <svelte:element this={tag} {...attrs} />
        {/each}
      </svg>
    {/if}
    <span>{label}</span>
  </button>
</div>

<style>
  .unlocking {
    position: absolute;
    left: 50%;
    bottom: calc(var(--space-2) + var(--inset-bottom));
    z-index: var(--z-tools);
    translate: -50% 0;
    padding: var(--space-1);
    background: var(--surface-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-md);
  }
  .unlock {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border: none;
    border-radius: var(--radius-row);
    background: none;
    font: var(--weight-strong) var(--text-sm) / 1.4 var(--font-ui);
    color: var(--text);
    cursor: default;
    transition: background var(--dur-fast) var(--ease-out);
  }
  .unlock:hover {
    background: var(--surface-hover);
  }
  .unlock:active {
    transform: scale(0.97);
  }
  svg {
    width: var(--icon-sm);
    height: var(--icon-sm);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  svg.wide {
    stroke-width: 2;
  }
</style>
