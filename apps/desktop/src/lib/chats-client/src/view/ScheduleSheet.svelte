<script lang="ts">
  import { untrack } from 'svelte'
  import { dayOf } from '../../../platform/src/api'
  import { DateField, Sheet, TimeField } from '../../../ui-controls/src/api'
  import { thisMinute } from './minute'
  import { atOf } from './remind-times'

  const { at, onpick, onclose }: { at: number; onpick: (at: number) => void; onclose: () => void } = $props()
  const two = (value: number) => String(value).padStart(2, '0')
  const start = new Date(untrack(() => at))
  let day = $state(dayOf(start))
  let clock = $state(`${two(start.getHours())}:${two(start.getMinutes())}`)
  const when = $derived(atOf(day, clock))
  const ready = $derived(when !== null && when > thisMinute())
</script>

<Sheet open title="Schedule message" {onclose}>
  <div class="when">
    <div class="fields">
      <DateField value={day} label="Date" clearable={false} onchange={(iso: string) => (day = iso)} />
      <TimeField value={clock} label="Time" placeholder="9:00" onchange={(one: string) => (clock = one)} />
    </div>
    <button type="button" class="orden-button schedule" disabled={!ready} onclick={() => when !== null && onpick(when)}
      >Schedule</button
    >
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
