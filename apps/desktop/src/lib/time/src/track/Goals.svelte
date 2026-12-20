<script lang="ts">
  import { EmptyState } from '../../../phone-kit/src/api'
  import { endOf, startOf } from '../days'
  import type { Goal, Per } from '../records'
  import { rangeTotals } from '../schedule'
  import { time } from '../time.svelte'
  import GoalRows from './GoalRows.svelte'

  const { now, onmanage }: { now: number; onmanage: () => void } = $props()
  const PERIODS: readonly { per: Per; title: string }[] = [
    { per: 'day', title: 'Today' },
    { per: 'week', title: 'This week' },
  ]
  function totalsOf(per: Per) {
    const from = startOf(per, now)
    return rangeTotals(time.spans, [], from, endOf(per, from), now, { untracked: false }).slices
  }
  const totals = $derived({ day: totalsOf('day'), week: totalsOf('week') })
  const done = (goal: Goal) => totals[goal.per].find((one) => one.activity === goal.activity)?.ms ?? 0
</script>

{#each PERIODS as period (period.per)}
  {@const goals = time.goals.filter((one) => one.per === period.per)}
  {#if goals.length}
    <h2 class="orden-section">{period.title}</h2>
    <GoalRows {goals} {done} />
  {/if}
{/each}
{#if !time.goals.length}
  <EmptyState mood="sleepy" words="Nothing here yet">
    <button type="button" class="orden-button" data-track-goals-manage onclick={onmanage}>Activities and goals</button>
  </EmptyState>
{/if}
