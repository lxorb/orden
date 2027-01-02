<script lang="ts">
  import { type LimitWindow, NEAR } from '../../ai-providers/src/api'
  import { daysAgo, localDate, localNumber } from '../../platform/src/api'
  import { when } from '../../ui-controls/src/api'
  import { Meter } from '../../ui-kit/src/late'

  const { windows }: { windows: readonly LimitWindow[] } = $props()
  const FULL = 90
  const UNITS = [
    ['week', 10_080],
    ['day', 1440],
    ['hour', 60],
    ['minute', 1],
  ] as const
  function lasting(minutes: number): string {
    for (const [unit, of] of UNITS) {
      const count = Math.round(minutes / of)
      if (count && Math.abs(minutes / of - count) < 0.02)
        return localNumber(count, { style: 'unit', unit, unitDisplay: 'long' })
    }
    return ''
  }
  function anew(at: number): string {
    const ahead = -daysAgo(at)
    return ahead > 0 && ahead <= 7
      ? localDate(at, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
      : when(at, 'medium')
  }
  function left({ minutes, name, used }: LimitWindow): string {
    const which = [minutes === null ? '' : lasting(minutes), name].filter(Boolean).join(', ')
    const share = localNumber(1 - used / 100, { style: 'percent', maximumFractionDigits: 0 })
    return `${which ? `${which}: ` : ''}${share} left`
  }
</script>

<div class="limits">
  {#each windows as one, at (at)}
    <div class="limit" data-limit>
      <Meter label={left(one)} share={1 - one.used / 100} near={one.used >= NEAR} full={one.used >= FULL} />
      <div class="words orden-quiet">
        <span>{left(one)}</span>
        {#if one.resets !== null}<span>Resets {anew(one.resets)}</span>{/if}
      </div>
    </div>
  {/each}
</div>

<style>
  .limits,
  .limit {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin-block: var(--space-2);
  }
  .limit {
    gap: var(--space-1);
    margin: 0;
  }
  .words {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-1) var(--space-3);
  }
</style>
