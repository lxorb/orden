<script lang="ts">
  import { dayOf } from '../../../platform/src/api'
  import { BottomSheet, Calendar } from '../../../ui-controls/src/api'

  const {
    open,
    now,
    day,
    onpick,
    onclose,
  }: { open: boolean; now: number; day: string; onpick: (day: string) => void; onclose: () => void } = $props()
  const today = $derived(dayOf(now))
</script>

<BottomSheet source="app" {open} label="Go to a day" {onclose} lands>
  <div class="pick" data-track-day-pick>
    <h2 class="title">Go to a day</h2>
    <Calendar value={day} label="Day" onpick={(picked: string) => onpick(picked < today ? picked : today)} />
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
