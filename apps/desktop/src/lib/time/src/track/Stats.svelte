<script lang="ts">
  import { BACK_MARK, NEXT_MARK, NextRow } from '../../../phone-kit/src/api'
  import { midnightOf } from '../../../platform/src/api'
  import { DateField } from '../../../ui-controls/src/api'
  import { segmented } from '../../../ui-kit/src/api'
  import ActivityMark from '../ActivityMark.svelte'
  import { isOwn } from '../counted'
  import { daysAfter } from '../days'
  import { length, nameOf, tintOf } from '../look'
  import Pie from '../Pie.svelte'
  import { rangeTotals } from '../schedule'
  import { time } from '../time.svelte'
  import { watchedMinutes } from '../watched.svelte'
  import {
    dayIso,
    holdsToday,
    isoDay,
    rangeOf,
    spanOf,
    type StatsRange,
    steppedRange,
    titleOf,
    withinRange,
  } from './range'

  const {
    now,
    range,
    untracked,
    onrange,
    onuntracked,
    onpick,
    onplaces,
  }: {
    now: number
    range: StatsRange
    untracked: boolean
    onrange: (range: StatsRange) => void
    onuntracked: (on: boolean) => void
    onpick: (drill: { activity: string; from: number; to: number }) => void
    onplaces: (span: { from: number; to: number }) => void
  } = $props()
  type Kind = StatsRange['kind']
  const RANGES: readonly { id: Kind; label: string }[] = [
    { id: 'day', label: 'Day' },
    { id: 'week', label: 'Week' },
    { id: 'month', label: 'Month' },
    { id: 'year', label: 'Year' },
    { id: 'custom', label: 'Custom' },
  ]
  const today = $derived(midnightOf(now))
  const span = $derived(spanOf(range, today))
  const from = $derived(span[0])
  const to = $derived(span[1])
  const current = $derived(holdsToday(range, today))
  const latest = $derived(to > today)
  const minutes = watchedMinutes(() => [from, to])
  const totals = $derived(rangeTotals(time.spans, minutes.list, from, to, now, { untracked }))
  const rows = $derived(
    [...totals.slices].sort(
      (one, other) => Number(one.activity === null) - Number(other.activity === null) || other.ms - one.ms,
    ),
  )
  const placed = $derived(
    time.spans.some((one) => !isOwn(one) && one.place !== null && one.start < to && (one.end ?? now) > from),
  )
  const goals = $derived(
    range.kind === 'custom' || range.kind === 'year' ? [] : time.goals.filter((one) => one.per === range.kind),
  )
  const done = (activity: string) => totals.slices.find((one) => one.activity === activity)?.ms ?? 0
  const until = $derived(Math.min(to, daysAfter(today, 1)))
  function home() {
    if (range.kind !== 'custom') onrange({ kind: range.kind, at: null })
  }
  function bound(which: 'from' | 'to', iso: string) {
    const day = isoDay(iso)
    if (day === null || range.kind !== 'custom') return
    onrange(withinRange({ ...range, [which]: day }, which, today))
  }
  const quiet = $derived(
    range.kind === 'custom'
      ? 'in these days'
      : !current
        ? `that ${range.kind}`
        : range.kind === 'day'
          ? 'today'
          : `this ${range.kind}`,
  )
</script>

<div class="orden-segmented ranges" role="radiogroup" aria-label="Range" use:segmented>
  {#each RANGES as one (one.id)}
    <button
      type="button"
      role="radio"
      class:on={range.kind === one.id}
      aria-checked={range.kind === one.id}
      data-track-range={one.id}
      onclick={() => onrange(rangeOf(one.id, range, today))}>{one.label}</button
    >
  {/each}
</div>
<div class="moving" data-track-step>
  <button
    type="button"
    class="orden-glyph step"
    aria-label="Before"
    data-track-step-before
    onclick={() => onrange(steppedRange(range, -1, today))}
  >
    <svg viewBox="0 0 13 13" aria-hidden="true"><path d={BACK_MARK} /></svg>
  </button>
  <span class="title" data-track-title>{titleOf(range, today)}</span>
  <button
    type="button"
    class="orden-glyph step"
    aria-label="After"
    data-track-step-after
    disabled={latest}
    onclick={() => onrange(steppedRange(range, 1, today))}
  >
    <svg viewBox="0 0 13 13" aria-hidden="true"><path d={NEXT_MARK} /></svg>
  </button>
  {#if !current && range.kind !== 'custom'}
    <button type="button" class="orden-chip today" data-track-step-today onclick={home}>Today</button>
  {/if}
</div>
{#if range.kind === 'custom'}
  <div class="bounds" data-track-bounds>
    <DateField label="From" value={dayIso(range.from)} onchange={(iso: string) => bound('from', iso)} />
    <DateField label="To" value={dayIso(range.to)} onchange={(iso: string) => bound('to', iso)} />
  </div>
{/if}
<div class="pie" data-track-total={totals.ms} data-track-untracked-ms={totals.untracked}>
  <Pie slices={totals.slices} ms={totals.ms} tracked={totals.untracked > 0 ? totals.ms - totals.untracked : null} />
</div>
{#if rows.length}
  <ul class="card" aria-label="Activities">
    {#each rows as row (row.activity)}
      {@const activity = row.activity}
      <li>
        {#if activity === null}
          <div class="orden-row row unset" data-track-row="Untracked">
            <span class="hatch" aria-hidden="true"></span>
            <span class="orden-row-label name">Untracked</span>
            <span class="ms">{length(row.ms)}</span>
            <span class="share">{Math.round((row.ms / Math.max(totals.ms, 1)) * 100)}%</span>
          </div>
        {:else}
          <button
            type="button"
            class="orden-row row"
            style:--tint={tintOf(activity)}
            data-track-row={nameOf(activity, 'Not set')}
            onclick={() => onpick({ activity, from, to: until })}
          >
            <ActivityMark {activity} size={20} />
            <span class="orden-row-label name" dir="auto">{nameOf(activity, 'Not set')}</span>
            <span class="ms">{length(row.ms)}</span>
            <span class="share">{Math.round((row.ms / Math.max(totals.ms, 1)) * 100)}%</span>
          </button>
        {/if}
      </li>
    {/each}
  </ul>
{:else}
  <p class="none">
    Nothing tracked {quiet}. Start a timer on Now, or add a block on Day.
  </p>
{/if}
<div class="card">
  <button
    type="button"
    role="switch"
    class="orden-row line"
    aria-checked={untracked}
    data-track-untracked
    onclick={() => onuntracked(!untracked)}
  >
    <span class="orden-row-label">Untracked</span>
    <span class="orden-switch" class:on={untracked} aria-hidden="true"></span>
  </button>
  {#if placed}
    <span class="places" data-track-places>
      <NextRow label="Where time went" onclick={() => onplaces({ from, to: until })} />
    </span>
  {/if}
</div>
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
  .moving {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    margin-block: calc(-1 * var(--space-2));
  }
  .step {
    flex: none;
    width: var(--touch-target);
  }
  .step:disabled {
    color: var(--line-strong);
  }
  .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-strong);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .today {
    flex: none;
    min-height: var(--touch-target);
  }
  .line {
    justify-content: space-between;
  }
  .places {
    display: contents;
  }
  .places :global(button) {
    box-shadow: inset 0 1px var(--line);
  }
  .unset .name {
    color: var(--muted-strong);
  }
  .hatch {
    flex: none;
    width: 20px;
    height: 20px;
    border-radius: 6px;
    background: repeating-linear-gradient(135deg, var(--muted) 0 2px, transparent 2px 5px);
  }
  .ranges {
    flex: none;
    width: 100%;
    grid-auto-columns: minmax(0, 1fr);
  }
  .ranges button {
    min-width: 0;
    padding-inline: var(--space-1);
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
