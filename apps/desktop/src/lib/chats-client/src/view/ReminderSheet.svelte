<script lang="ts">
  import { addDays } from '@orden/markdown/days'
  import { dayOf, instantAt } from '../../../platform/src/api'
  import { DateField, Sheet, TimeField } from '../../../ui-controls/src/api'
  import { thisMinute } from './minute'
  import { remindTimes } from './remind-times'

  const { onpick, onclose }: { onpick: (at: number) => void; onclose: () => void } = $props()
  const now = new Date()
  let day = $state(addDays(dayOf(now), 1))
  let clock = $state('09:00')
  const at = $derived(instantAt(day, clock))
  const ready = $derived(at > thisMinute())
</script>

<Sheet source="chat" open title="Add a reminder" width="22rem" {onclose}>
  <div class="remind">
    <div class="soon">
      {#each remindTimes(now) as one (one.label)}
        <button type="button" class="orden-chip" onclick={() => onpick(one.at)}>{one.label}</button>
      {/each}
    </div>
    <div class="when">
      <DateField label="Day" value={day} clearable={false} onchange={(iso: string) => (day = iso)} />
      <TimeField label="Time" value={clock} onchange={(next: string) => (clock = next)} />
    </div>
    <button type="button" class="orden-button" disabled={!ready} onclick={() => onpick(at)}>Set reminder</button>
  </div>
</Sheet>

<style>
  .remind {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .soon {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .when {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
</style>
