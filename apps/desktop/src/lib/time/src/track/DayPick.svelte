<script lang="ts">
  import { midnightOf } from '../../../platform/src/api'
  import { BottomSheet, Calendar } from '../../../ui-controls/src/api'
  import { dayIso, isoDay } from './range'

  const {
    open,
    now,
    day,
    onpick,
    onclose,
  }: { open: boolean; now: number; day: number; onpick: (day: number) => void; onclose: () => void } = $props()
  const today = $derived(midnightOf(now))
  function picked(iso: string) {
    const at = isoDay(iso)
    if (at !== null) onpick(Math.min(at, today))
  }
</script>

<BottomSheet {open} label="Go to a day" {onclose} lands>
  <div class="pick" data-track-day-pick>
    <h2 class="title">Go to a day</h2>
    <Calendar value={dayIso(day)} label="Day" onpick={picked} />
    <div class="acts">
      <button type="button" class="orden-chip" onclick={() => onpick(today)}>Today</button>
    </div>
  </div>
</BottomSheet>

<style>
  .pick {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .title {
    margin: 0;
    color: var(--text-strong);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
  }
  .acts {
    display: flex;
    justify-content: flex-end;
  }
</style>
