<script lang="ts">
  import { untrack } from 'svelte'
  import { pad } from '@orden/markdown/days'
  import BottomSheet from './BottomSheet.svelte'
  import { clockOf, hourWords } from './calendar'
  import Wheel from './Wheel.svelte'

  const {
    open,
    label,
    value,
    clearable = true,
    onpick,
    onclose,
  }: {
    open: boolean
    label: string
    value: string
    clearable?: boolean
    onpick: (clock: string) => void
    onclose: () => void
  } = $props()
  const HOURS = Array.from({ length: 24 }, (_, hour) => hourWords(hour))
  const MINUTES = Array.from({ length: 60 }, (_, minute) => pad(minute))
  let picked = $state({ hour: 9, minute: 0 })
  $effect.pre(() => {
    if (open) picked = clockOf(untrack(() => value)) ?? { hour: 9, minute: 0 }
  })
</script>

<BottomSheet source="app" {open} {label} {onclose} lands>
  <div class="clock" data-clock-sheet>
    <h2 class="orden-title">{label}</h2>
    <div class="wheels">
      <Wheel label="Hour" words={HOURS} at={picked.hour} onpick={(at: number) => (picked.hour = at)} />
      <span class="colon" aria-hidden="true">:</span>
      <Wheel label="Minute" words={MINUTES} at={picked.minute} onpick={(at: number) => (picked.minute = at)} />
    </div>
    <div class="acts orden-acts">
      {#if clearable && value}
        <button type="button" class="orden-button is-quiet" onclick={() => onpick('')}>Clear</button>
      {/if}
      <button
        type="button"
        class="orden-button"
        data-clock-done
        onclick={() => onpick(`${pad(picked.hour)}:${pad(picked.minute)}`)}>Done</button
      >
    </div>
  </div>
</BottomSheet>

<style>
  .clock {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .wheels {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .colon {
    color: var(--muted);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
  }
  .acts button {
    min-width: calc(var(--touch-target) * 2);
    min-height: var(--touch-target);
  }
</style>
