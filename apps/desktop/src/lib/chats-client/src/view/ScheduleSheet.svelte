<script lang="ts">
  import { untrack } from 'svelte'
  import { clockOf, dayOf, instantAt } from '../../../platform/src/api'
  import { DateField, Sheet, TimeField } from '../../../ui-controls/src/api'
  import { thisMinute } from './minute'

  const { at, onpick, onclose }: { at: number; onpick: (at: number) => void; onclose: () => void } = $props()
  const start = untrack(() => at)
  let day = $state(dayOf(start))
  let clock = $state(clockOf(start))
  const when = $derived(instantAt(day, clock))
  const ready = $derived(when > thisMinute())
</script>

<Sheet source="chat" open title="Schedule message" {onclose}>
  <div class="when">
    <div class="fields">
      <DateField value={day} label="Date" clearable={false} onchange={(iso: string) => (day = iso)} />
      <TimeField value={clock} label="Time" placeholder="9:00" onchange={(one: string) => (clock = one)} />
    </div>
    <button type="button" class="orden-button schedule" disabled={!ready} onclick={() => onpick(when)}>Schedule</button>
  </div>
</Sheet>

<style>
  .when {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-4) var(--space-4);
  }
  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .schedule {
    align-self: flex-end;
  }
</style>
