<script lang="ts">
  import { midnightOf } from '../../../platform/src/api'
  import { DateField } from '../../../ui-controls/src/api'
  import { segmented } from '../../../ui-kit/src/api'
  import ActivityMark from '../ActivityMark.svelte'
  import { daysAfter, endOf, startOf } from '../days'
  import { length, nameOf, tintOf } from '../look'
  import Pie from '../Pie.svelte'
  import { rangeTotals } from '../schedule'
  import { time } from '../time.svelte'
  import { watchedMinutes } from '../watched.svelte'
  import { dayIso, isoDay, type StatsRange, withinRange } from './range'

  const {
    now,
    range,
    onrange,
    onpick,
  }: {
    now: number
    range: StatsRange
    onrange: (range: StatsRange) => void
    onpick: (drill: { activity: string; from: number; to: number }) => void
  } = $props()
  type Kind = StatsRange['kind']
  const RANGES: readonly { id: Kind; label: string }[] = [
    { id: 'day', label: 'Day' },
    { id: 'week', label: 'Week' },
    { id: 'month', label: 'Month' },
    { id: 'custom', label: 'Custom' },
  ]
  const today = $derived(midnightOf(now))
  const from = $derived(range.kind === 'custom' ? range.from : startOf(range.kind, today))
  const to = $derived(range.kind === 'custom' ? daysAfter(range.to, 1) : endOf(range.kind, from))
  const minutes = watchedMinutes(() => [from, to])
  const totals = $derived(rangeTotals(time.spans, minutes.list, from, to, now, { untracked: false }))
  const rows = $derived([...totals.slices].sort((one, other) => other.ms - one.ms))
  const goals = $derived(range.kind === 'custom' ? [] : time.goals.filter((one) => one.per === range.kind))
  const done = (activity: string) => totals.slices.find((one) => one.activity === activity)?.ms ?? 0
  function chosen(kind: Kind) {
    if (kind !== 'custom') onrange({ kind })
    else if (range.kind !== 'custom') onrange({ kind, from: daysAfter(today, -6), to: today })
  }
  function bound(which: 'from' | 'to', iso: string) {
    const day = isoDay(iso)
    if (day === null || range.kind !== 'custom') return
    onrange(withinRange({ ...range, [which]: day }, which, today))
  }
</script>

<div class="orden-segmented ranges" role="radiogroup" aria-label="Range" use:segmented>
  {#each RANGES as one (one.id)}
    <button
      type="button"
      role="radio"
      class:on={range.kind === one.id}
      aria-checked={range.kind === one.id}
      data-track-range={one.id}
      onclick={() => chosen(one.id)}>{one.label}</button
    >
  {/each}
</div>
{#if range.kind === 'custom'}
  <div class="bounds" data-track-bounds>
    <DateField label="From" value={dayIso(range.from)} onchange={(iso: string) => bound('from', iso)} />
    <DateField label="To" value={dayIso(range.to)} onchange={(iso: string) => bound('to', iso)} />
  </div>
{/if}
<div class="pie" data-track-total={totals.ms}><Pie slices={totals.slices} ms={totals.ms} /></div>
{#if rows.length}
  <ul class="card" aria-label="Activities">
    {#each rows as row (row.activity)}
      {@const activity = row.activity}
      <li>
        <button
          type="button"
          class="orden-row row"
          style:--tint={tintOf(activity)}
          data-track-row={nameOf(activity, 'Not set')}
          disabled={activity === null}
          onclick={() => activity !== null && onpick({ activity, from, to: Math.min(to, daysAfter(today, 1)) })}
        >
          <ActivityMark {activity} size={20} />
          <span class="orden-row-label name" dir="auto">{nameOf(activity, 'Not set')}</span>
          <span class="ms">{length(row.ms)}</span>
          <span class="share">{Math.round((row.ms / Math.max(totals.ms, 1)) * 100)}%</span>
        </button>
      </li>
    {/each}
  </ul>
{:else}
  <p class="none">
    Nothing tracked {range.kind === 'day' ? 'today' : range.kind === 'custom' ? 'in these days' : `this ${range.kind}`}.
    Start a timer on Now, or add a block on Day.
  </p>
{/if}
{#if goals.length}
  <h2 class="orden-section">Goals</h2>
  <ul class="card" aria-label="Goals">
    {#each goals as goal (goal.id)}
      <li class="orden-row row goal" style:--tint={tintOf(goal.activity)}>
        <ActivityMark activity={goal.activity} size={20} />
        <div class="bar" style:--accent={tintOf(goal.activity)}>
          <div
            class="orden-meter"
            role="meter"
            aria-label={nameOf(goal.activity, 'Goal')}
            aria-valuemin={0}
            aria-valuemax={goal.ms}
            aria-valuenow={Math.min(done(goal.activity), goal.ms)}
          >
            <div class="orden-meter-fill" style:width="{Math.min(1, done(goal.activity) / goal.ms) * 100}%"></div>
          </div>
        </div>
        <span class="ms">{length(done(goal.activity))} of {length(goal.ms)}</span>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .ranges {
    flex: none;
    width: 100%;
  }
  .bounds {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .bounds > :global(*) {
    flex: 1 1 9rem;
    min-width: 0;
  }
  .bounds :global(button),
  .bounds :global(input) {
    min-height: var(--touch-target);
  }
  .pie {
    display: grid;
    place-items: center;
    padding: var(--space-2) 0;
  }
  .card {
    flex: none;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    border-radius: var(--card-radius);
    background: var(--surface);
    overflow: hidden;
  }
  .card > :not(:first-child) {
    box-shadow: inset 0 1px var(--line);
  }
  .row {
    --radius-row: 0px;
    width: 100%;
    gap: var(--space-3);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ms,
  .share {
    flex: none;
    font-size: var(--text-base);
    font-variant-numeric: tabular-nums;
  }
  .share {
    min-width: calc(var(--touch-target) - var(--space-1));
    color: var(--muted-strong);
    text-align: end;
  }
  .bar {
    flex: 1;
    min-width: 0;
  }
  .none {
    margin: 0;
    color: var(--muted-strong);
    text-align: center;
  }
</style>
