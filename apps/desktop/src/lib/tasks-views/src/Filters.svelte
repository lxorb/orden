<script lang="ts">
  import { GROUPING_NAMES, GROUPINGS, isGrouping, SORTS } from '../../tasks-model/src/api'
  import ChipPick from './ChipPick.svelte'
  import { type Shown, SORT_NAMES } from './shown.svelte'
  import Travel from './Travel.svelte'

  const { shown }: { shown: Shown } = $props()
  const NONE = 'none'
  const board = $derived(shown.where === 'board')
  const groupings = $derived([
    ...(board ? [] : [{ value: NONE, label: 'None' }]),
    ...GROUPINGS.map((one) => ({ value: one, label: GROUPING_NAMES[one] })),
  ])
  function group(next: string) {
    const picked = isGrouping(next) ? next : null
    if (!board) shown.setGroup(picked)
    else if (picked) shown.setGrouping(picked)
  }
</script>

<div class="filters">
  <button
    type="button"
    class="orden-chip"
    class:is-on={shown.showDone}
    aria-pressed={shown.showDone}
    data-todos-show-done
    onclick={() => shown.setShowDone(!shown.showDone)}>Show done</button
  >
  {#if board}
    <Travel {shown} />
  {/if}
  <ChipPick
    label="Label"
    search="Search labels"
    data-todos-label
    value={shown.filter.label ?? ''}
    on={shown.filter.label !== null}
    first={{ value: '', label: 'All labels' }}
    options={shown.labels.map((one) => ({ value: one, label: one }))}
    onchange={(next: string) => shown.setLabel(next === '' ? null : next)}
  />
</div>
<ChipPick
  name="Group"
  label="Group"
  data-todos-group
  value={board ? shown.grouping : (shown.group ?? NONE)}
  options={groupings}
  onchange={group}
/>
<ChipPick
  name="Sort"
  label="Sort"
  data-todos-sort
  value={shown.sort}
  options={SORTS.map((sort) => ({ value: sort, label: SORT_NAMES[sort] }))}
  onchange={(next: string) => shown.setSort(next as (typeof SORTS)[number])}
/>

<style>
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }
</style>
