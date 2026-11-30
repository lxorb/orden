<script lang="ts">
  import { untrack } from 'svelte'
  import { DateField, Sheet, TimeField } from '../../../ui-controls/src/api'

  const { at, onpick, onclose }: { at: number; onpick: (at: number) => void; onclose: () => void } = $props()
  const two = (value: number) => String(value).padStart(2, '0')
  const start = new Date(untrack(() => at))
  let day = $state(`${String(start.getFullYear())}-${two(start.getMonth() + 1)}-${two(start.getDate())}`)
  let clock = $state(`${two(start.getHours())}:${two(start.getMinutes())}`)
  const when = $derived.by(() => {
    const [year, month, date] = day.split('-').map(Number)
    const [hours, minutes] = clock.split(':').map(Number)
    if (year === undefined || month === undefined || date === undefined) return Number.NaN
    return new Date(year, month - 1, date, hours ?? Number.NaN, minutes ?? Number.NaN).getTime()
  })
  let now = $state(Date.now())
  $effect(() => {
    const ticking = setInterval(() => (now = Date.now()), 30_000)
    return () => clearInterval(ticking)
  })
  const ready = $derived(Number.isFinite(when) && when > now)
</script>

<Sheet open title="Schedule message" {onclose}>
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
