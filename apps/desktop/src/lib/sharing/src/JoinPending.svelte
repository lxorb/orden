<script lang="ts">
  import { Cross } from '../../ui-kit/src/api'
  import { joining, whatIsShared, whoShares } from './joining.svelte'
  import Pulse from './Pulse.svelte'

  const said = $derived(
    joining.step === 'waiting' ? `Waiting for ${whoShares(joining.invitation)}` : whatIsShared(joining.invitation),
  )
</script>

{#if joining.aside}
  <div class="orden-bar pending">
    <button type="button" class="open" onclick={() => joining.reopen()}>
      {#if joining.step === 'waiting'}<Pulse />{/if}
      {said}
    </button>
    {#if joining.step === 'asking'}
      <button type="button" class="orden-glyph" aria-label="Dismiss" title="Dismiss" onclick={() => joining.dismiss()}>
        <Cross />
      </button>
    {/if}
  </div>
{/if}

<style>
  .pending {
    grid-column: 2;
    align-items: center;
    animation: pill-in var(--dur-base) var(--ease-spring);
  }
  .open {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--row-height);
    padding-inline: var(--space-3);
    border: none;
    background: none;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    color: var(--text);
    cursor: default;
  }
  :global([data-touch]) .pending {
    grid-column: 1;
    justify-self: center;
  }
  @keyframes pill-in {
    from {
      opacity: 0;
      transform: translateY(var(--space-3));
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .pending {
      animation: none;
    }
  }
</style>
