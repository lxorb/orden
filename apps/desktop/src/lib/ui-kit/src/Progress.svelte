<script lang="ts">
  import { busy } from './busy.svelte'
  import Sweep from './Sweep.svelte'

  const { over = false }: { over?: boolean } = $props()
  const DELAY = 200
  let showing = $state(false)
  $effect(() => {
    if (!busy.active) {
      showing = false
      return
    }
    const timer = setTimeout(() => (showing = true), DELAY)
    return () => clearTimeout(timer)
  })
</script>

{#if busy.trouble}
  <div class="track failed" class:over role="status" data-covers {@attach busy.troubles.card}>
    <div class="line"></div>
    <p class="said">{busy.trouble}</p>
  </div>
{:else if showing}
  <div class="track" class:over role="status" data-covers aria-label={busy.label ?? undefined}>
    <Sweep />
    {#if busy.told}
      <p class="said told"><span>{busy.label}</span><span>{busy.told}</span></p>
    {/if}
  </div>
{/if}

<style>
  .track {
    position: absolute;
    inset: 0 0 auto 0;
    z-index: var(--z-float);
    pointer-events: none;
    animation: fade-in var(--dur-fast) var(--ease-out);
  }
  .over {
    position: fixed;
    inset: calc(var(--inset-top) + var(--touch-row)) var(--inset-right) auto var(--inset-left);
    z-index: var(--z-notice);
  }
  .failed .line {
    height: 2px;
    border-radius: 1px;
    background: var(--danger);
  }
  .said {
    margin: var(--space-2) auto 0;
    width: fit-content;
    max-width: min(30rem, calc(100% - var(--space-6)));
    padding: var(--space-and-half) var(--space-3);
    border-radius: var(--radius-md);
    background: var(--surface-3);
    box-shadow: var(--shadow-sm);
    color: var(--danger-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    text-align: center;
    overflow-wrap: anywhere;
  }
  .told {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-2);
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
</style>
