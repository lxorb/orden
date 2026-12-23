<script lang="ts">
  import { held, Unloaded } from '../../ui-kit/src/api'
  import DayLanes from './DayLanes.svelte'
  import { sensesDevice } from './machine'
  import { piecesIn, spanAt } from './days'
  import { hoursShown } from './lanes'
  import { time } from './time.svelte'
  import { watchedMinutes } from './watched.svelte'

  const { day: dated, now }: { day: string; now: number } = $props()
  const [day, next] = $derived(spanAt('day', dated))
  const minutes = watchedMinutes(() => [day, next])
  const shown = $derived(
    hoursShown(day, next, [
      ...piecesIn(time.spans, day, next, now).flatMap((one) => [one.from, one.to]),
      ...minutes.list.map((one) => one.at),
      ...(now >= day && now < next ? [now] : []),
    ]),
  )
  const deviceLanes = held(() => import('./DeviceLanes.svelte'))
</script>

<section class="timeline" aria-label="Timeline" data-time-timeline>
  <DayLanes from={shown[0]} to={shown[1]} minutes={minutes.list} {now} />
  {#if sensesDevice(minutes.list)}
    {#await deviceLanes() then DeviceLanes}
      <DeviceLanes from={shown[0]} to={shown[1]} minutes={minutes.list} />
    {:catch}
      <Unloaded />
    {/await}
  {/if}
</section>

<style>
  .timeline {
    min-width: 0;
    padding: var(--space-4);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--shadow-sm);
  }
  @container time-tab (max-width: 879px) {
    .timeline {
      padding: var(--space-3);
    }
  }
</style>
