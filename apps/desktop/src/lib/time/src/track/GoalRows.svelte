<script lang="ts">
  import { RowCard } from '../../../phone-kit/src/api'
  import ActivityMark from '../ActivityMark.svelte'
  import { length, nameOf, tintOf } from '../look'
  import type { Goal } from '../records'

  const { goals, done }: { goals: readonly Goal[]; done: (goal: Goal) => number } = $props()
</script>

<RowCard>
  {#each goals as goal (goal.id)}
    {@const spent = done(goal)}
    <li class="orden-row is-tall row" data-track-goal-row={goal.id}>
      <ActivityMark activity={goal.activity} size={20} />
      <div class="what">
        <span class="line">
          <span class="orden-row-label" dir="auto">{nameOf(goal.activity, 'Goal')}</span>
          <span class="orden-row-meta">{length(spent)} of {length(goal.ms)}</span>
        </span>
        <div
          class="orden-meter"
          role="meter"
          aria-label={nameOf(goal.activity, 'Goal')}
          aria-valuemin={0}
          aria-valuemax={goal.ms}
          aria-valuenow={Math.min(spent, goal.ms)}
          style:--accent={tintOf(goal.activity)}
        >
          <div class="orden-meter-fill" style:width="{Math.min(1, spent / goal.ms) * 100}%"></div>
        </div>
      </div>
    </li>
  {/each}
</RowCard>

<style>
  .row {
    gap: var(--space-3);
  }
  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .line {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
  }
</style>
