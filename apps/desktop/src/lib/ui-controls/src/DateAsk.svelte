<script lang="ts">
  import { untrack } from 'svelte'
  import { dayOf, fade, LAYER } from '../../platform/src/api'
  import { hang, layer, spendClick } from '../../ui-kit/src/api'
  import Calendar from './Calendar.svelte'
  import TimeField from './TimeField.svelte'
  import { trap } from './trap'

  const {
    kind,
    value,
    at,
    fromToday = false,
    onpick,
  }: {
    kind: 'date' | 'time'
    value: string
    at: DOMRect
    fromToday?: boolean
    onpick: (value: string | null) => void
  } = $props()
  let clock = $state(untrack(() => value))
  $effect(() => layer('app', true, () => onpick(null)))
  function onkeydown(event: KeyboardEvent) {
    if (event.key !== 'Tab' || kind !== 'date') return
    event.preventDefault()
    event.stopPropagation()
    onpick(null)
  }
</script>

<div
  class="orden-scrim is-clear catch"
  role="presentation"
  onpointerdown={(event) => {
    spendClick(event)
    onpick(null)
  }}
></div>
{#key at}
  <div
    class="orden-layer ask"
    role="dialog"
    aria-label={kind === 'date' ? 'Choose a date' : 'Choose a time'}
    tabindex="-1"
    use:hang={{ at }}
    use:trap
    {onkeydown}
    transition:fade|global={{ duration: LAYER.fade }}
  >
    {#if kind === 'date'}
      <Calendar {value} {fromToday} autofocus onpick={(iso: string) => onpick(iso)} />
      <div class="foot">
        <button type="button" class="orden-chip" onclick={() => onpick(dayOf())}>Today</button>
      </div>
    {:else}
      <form
        class="time"
        onsubmit={(event) => {
          event.preventDefault()
          onpick(clock || null)
        }}
      >
        <TimeField
          value={clock}
          label="Time"
          placeholder="9:30"
          autofocus
          onchange={(next: string) => (clock = next)}
        />
        <button type="submit" class="orden-chip">Set</button>
      </form>
    {/if}
  </div>
{/key}

<style>
  .catch {
    z-index: calc(var(--z-menu) - 1);
  }
  .ask {
    overflow-y: auto;
    outline: none;
  }
  .foot {
    display: flex;
    gap: var(--space-2);
    padding: 0 var(--space-2) var(--space-2);
  }
  .time {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 220px;
    padding: var(--space-2);
  }
</style>
