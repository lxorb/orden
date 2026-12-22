<script lang="ts">
  import { Sweep } from '../../../ui-kit/src/api'
  import { shortcuts } from '../../../shortcuts/src/api'
  import { type Status, statusLine } from './arrival.svelte'

  const { status, onretry }: { status: Status; onretry: () => void } = $props()
  const failed = $derived('failed' in status)
  const gone = $derived('gone' in status)
  const held = $derived('held' in status ? status : null)
  const stopped = $derived('press' in status ? status.press : null)
  const now = $derived(failed || held !== null || stopped !== null)
  const keys = $derived(shortcuts.keys('terminal.reconnect'))
</script>

{#if stopped !== 'Restart'}<div class="orden-scrim veil" class:now aria-hidden="true"></div>{/if}
<div class="status" class:failed={failed || held !== null} class:stopped class:now role="status">
  {#if !stopped}<p>{statusLine(status)}</p>{/if}
  {#if stopped}
    <button type="button" class="orden-button" onclick={onretry}
      >{stopped}{#if keys}<kbd class="orden-keys">{keys}</kbd>{/if}</button
    >
  {:else if held}
    <button type="button" class="orden-button" onclick={onretry}>{held.taken ? 'Take back' : 'Take over'}</button>
  {:else if failed}
    <button type="button" class="orden-button" onclick={onretry}>{gone ? 'New online terminal' : 'Try again'}</button>
  {:else}
    <div class="sweep"><Sweep /></div>
  {/if}
</div>

<style>
  .veil {
    --scrim-z: var(--z-raised);
    position: absolute;
    pointer-events: none;
    animation: fade-in var(--dur-base) var(--ease-out) var(--dur-slow) both;
  }
  .status {
    position: absolute;
    top: 50%;
    left: 50%;
    translate: -50% -50%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    max-width: min(24rem, calc(100% - var(--space-6)));
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-md);
    animation: arrive var(--dur-base) var(--ease-out) var(--dur-slow) both;
  }
  .now {
    animation-delay: 0s;
  }
  .status.stopped {
    padding: var(--space-2);
  }
  p {
    margin: 0;
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    text-align: center;
  }
  .failed p {
    color: var(--text-strong);
  }
  .sweep {
    width: 6rem;
  }
  @keyframes arrive {
    from {
      opacity: 0;
      scale: 0.97;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .veil,
    .status {
      animation-name: none;
    }
  }
</style>
