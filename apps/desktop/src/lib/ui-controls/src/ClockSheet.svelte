<script lang="ts">
  import { untrack } from 'svelte'
  import BottomSheet from './BottomSheet.svelte'
  import { hourWords } from './calendar'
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
  const MINUTES = Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, '0'))
  let hour = $state(9)
  let minute = $state(0)
  $effect.pre(() => {
    if (!open) return
    const parts = /^(\d{2}):(\d{2})/.exec(untrack(() => value))
    hour = parts ? Number(parts[1]) : 9
    minute = parts ? Number(parts[2]) : 0
  })
  const two = (count: number) => String(count).padStart(2, '0')
</script>

<BottomSheet {open} {label} {onclose} lands>
  <div class="clock" data-clock-sheet>
    <h2 class="title">{label}</h2>
    <div class="wheels">
      <Wheel label="Hour" words={HOURS} at={hour} onpick={(at: number) => (hour = at)} />
      <span class="colon" aria-hidden="true">:</span>
      <Wheel label="Minute" words={MINUTES} at={minute} onpick={(at: number) => (minute = at)} />
    </div>
    <div class="acts">
      {#if clearable && value}
        <button type="button" class="orden-button is-quiet" onclick={() => onpick('')}>Clear</button>
      {/if}
      <button type="button" class="orden-button" data-clock-done onclick={() => onpick(`${two(hour)}:${two(minute)}`)}
        >Done</button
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
  .title {
    margin: 0;
    color: var(--text-strong);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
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
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
  .acts button {
    min-width: calc(var(--touch-target) * 2);
    min-height: var(--touch-target);
  }
</style>
