<script lang="ts">
  import { GROUPING_NAMES, GROUPINGS, SORTS } from '../../tasks-model/src/api'
  import { type Shown, SORT_NAMES } from '../../tasks-views/src/api'
  import { PhonePage, PickRow, SwitchRow } from '../../phone-kit/src/api'
  import { DateField } from '../../ui-controls/src/api'

  const { shown, board, onback }: { shown: Shown; board: boolean; onback: () => void } = $props()
  const label = $derived(shown.filter.label)
</script>

<PhonePage data-todo-sorting-page title={board ? 'Board view' : 'Sort and filter'} {onback} name="sorting">
  <h2 class="orden-section" id="todo-sort">Sort by</h2>
  <div class="card" role="radiogroup" aria-labelledby="todo-sort">
    {#each SORTS as one (one)}
      <PickRow
        label={SORT_NAMES[one]}
        on={shown.sort === one}
        data-todo-sort={one}
        onclick={() => shown.setSort(one)}
      />
    {/each}
  </div>
  {#if board}
    <h2 class="orden-section" id="todo-group">Columns</h2>
    <div class="card" role="radiogroup" aria-labelledby="todo-group">
      {#each GROUPINGS as one (one)}
        <PickRow
          label={GROUPING_NAMES[one]}
          on={shown.grouping === one}
          data-todo-group={one}
          onclick={() => shown.setGrouping(one)}
        />
      {/each}
    </div>
  {/if}
  <h2 class="orden-section">Show</h2>
  <div class="card">
    <SwitchRow
      label="Done todos"
      on={shown.showDone}
      data-todo-show-done
      onchange={(on: boolean) => shown.setShowDone(on)}
    />
  </div>
  <h2 class="orden-section">Travel in time</h2>
  <DateField
    label="Travel in time"
    value={shown.travelled ?? ''}
    placeholder="Today"
    fromToday
    onchange={(day: string) => shown.travel(day)}
  />
  <h2 class="orden-section" id="todo-label">Label</h2>
  <div class="card" role="radiogroup" aria-labelledby="todo-label">
    <PickRow label="All labels" on={label === null} data-todo-label="" onclick={() => shown.setLabel(null)} />
    {#each shown.labels as one (one)}
      <PickRow label={one} on={label === one} data-todo-label={one} onclick={() => shown.setLabel(one)} />
    {/each}
  </div>
</PhonePage>
