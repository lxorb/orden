<script lang="ts">
  import { onMount } from 'svelte'
  import {
    account,
    AVAILABILITIES,
    AVAILABILITY_INK,
    AVAILABILITY_WORDS,
    availabilityOf,
    chooseAvailability,
  } from '../../accounts/src/api'
  import { AVAILABILITY_ICONS } from './availability-rows'

  const now = $derived(availabilityOf(account.user))
  onMount(() => void account.reread())
</script>

{#if account.user}
  <div class="choice" role="radiogroup" aria-label="Status" data-status-choice>
    {#each AVAILABILITIES as one (one)}
      <button
        type="button"
        role="radio"
        class="orden-row one"
        aria-checked={now === one}
        data-status={one}
        onclick={() => void chooseAvailability(one).catch(() => undefined)}
      >
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
          {#each AVAILABILITY_ICONS[one] as [tag, attrs], at (at)}
            <svelte:element this={tag} {...attrs} />
          {/each}
        </svg>
        <span class="dot" style:background={AVAILABILITY_INK[one]} aria-hidden="true"></span>
        <span class="words">{AVAILABILITY_WORDS[one]}</span>
        {#if now === one}<span class="tick" aria-hidden="true">✓</span>{/if}
      </button>
    {/each}
  </div>
{/if}

<style>
  .choice {
    display: flex;
    flex-direction: column;
    width: 100%;
  }
  .one {
    gap: var(--space-3);
    min-height: var(--touch-target);
    text-align: start;
  }
  .icon {
    flex: none;
    width: var(--icon-md);
    height: var(--icon-md);
    color: var(--muted);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .dot {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .words {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .tick {
    flex: none;
    color: var(--accent);
  }
</style>
