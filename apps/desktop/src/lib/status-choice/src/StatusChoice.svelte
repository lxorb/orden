<script lang="ts">
  import { onMount } from 'svelte'
  import {
    account,
    AVAILABILITIES,
    AVAILABILITY_DETAILS,
    AVAILABILITY_INK,
    AVAILABILITY_MARKS,
    AVAILABILITY_WORDS,
    availabilityOf,
    chooseAvailability,
  } from '../../accounts/src/api'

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
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" style:color={AVAILABILITY_INK[one]}>
          {#each AVAILABILITY_MARKS[one] as [tag, attrs], at (at)}
            <svelte:element this={tag} {...attrs} />
          {/each}
        </svg>
        <span class="words"
          >{AVAILABILITY_WORDS[one]}{#if AVAILABILITY_DETAILS[one]}<small>{AVAILABILITY_DETAILS[one]}</small>{/if}</span
        >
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
  }
  .words {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow-wrap: anywhere;
  }
  small {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .tick {
    flex: none;
    color: var(--accent);
  }
</style>
