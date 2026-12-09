<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { fade, LAYER, scale } from '../../platform/src/api'
  import { overlays } from '../../ui-kit/src/api'
  import { trap } from '../../ui-controls/src/api'
  import { crashAskDue } from '../../surfaces/src/api'
  import { usageChoice } from '../../usage/src/api'
  import { crashReports } from './choice.svelte'

  const first = crashAskDue()
  crashReports.ask()
  let sending = $state(crashReports.on)
  let helping = $state(usageChoice.helping)
  const words = $derived('Send crash reports to help improve Orden')
  const go = () => {
    if (!crashReports.asking) return
    if (first && helping !== usageChoice.helping) usageChoice.setHelping(helping)
    crashReports.answer(sending)
  }
  $effect(() => (crashReports.asking ? overlays.show(go) : undefined))
</script>

{#if crashReports.asking}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="orden-scrim scrim" transition:fade={{ duration: LAYER.fade }} onclick={go}></div>

  <div
    class="orden-screen is-centred sheet"
    use:trap
    role="dialog"
    aria-modal="true"
    aria-label={words}
    transition:scale={{ duration: LAYER.rise, start: LAYER.start, easing: cubicOut }}
  >
    {#if crashReports.hung}
      <p class="said">Orden stopped responding last time</p>
    {/if}
    <label class="tick">
      <input type="checkbox" class="orden-checkbox" bind:checked={sending} />
      <span>{words}</span>
    </label>
    {#if first}
      <label class="tick">
        <input type="checkbox" class="orden-checkbox" bind:checked={helping} />
        <span>Also share anonymous usage data</span>
      </label>
    {/if}
    <button type="button" class="orden-button" data-lands onclick={go}>Continue</button>
  </div>
{/if}

<style>
  .sheet {
    --screen-width: var(--screen-ask);
    z-index: var(--z-sheet);
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-4);
    padding: var(--space-5) var(--space-5) calc(var(--space-5) + var(--inset-bottom));
  }
  .said {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-strong);
  }
  .tick {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: 1.5;
    text-wrap: balance;
    color: var(--text-strong);
  }
  .tick input {
    flex: none;
    margin: 0.2em 0 0;
  }
  button {
    align-self: flex-end;
  }
</style>
