<script lang="ts">
  import { GROUPING_NAMES, GROUPINGS, SORTS } from '../../tasks-model/src/api'
  import { type Shown, SORT_NAMES } from '../../tasks-views/src/api'
  import { PhonePage } from '../../phone-kit/src/api'

  const { shown, board, onback }: { shown: Shown; board: boolean; onback: () => void } = $props()
  const label = $derived(shown.filter.label)
  const TICK = 'M2.8 6.8 5.3 9.3l4.9-5.6'
</script>

{#snippet pick(text: string, on: boolean, run: () => void, data: Record<string, string>)}
  <button type="button" role="radio" class="orden-row pick" aria-checked={on} {...data} onclick={run}>
    <span class="words">{text}</span>
    {#if on}<svg viewBox="0 0 13 13" aria-hidden="true"><path d={TICK} /></svg>{/if}
  </button>
{/snippet}

<div class="sorting" data-todo-sorting-page>
  <PhonePage title={board ? 'Board view' : 'Sort and filter'} {onback} name="sorting">
    <h2 class="orden-section" id="todo-sort">Sort by</h2>
    <div class="card" role="radiogroup" aria-labelledby="todo-sort">
      {#each SORTS as one (one)}
        {@render pick(SORT_NAMES[one], shown.sort === one, () => shown.setSort(one), { 'data-todo-sort': one })}
      {/each}
    </div>
    {#if board}
      <h2 class="orden-section" id="todo-group">Columns</h2>
      <div class="card" role="radiogroup" aria-labelledby="todo-group">
        {#each GROUPINGS as one (one)}
          {@render pick(GROUPING_NAMES[one], shown.grouping === one, () => shown.setGrouping(one), {
            'data-todo-group': one,
          })}
        {/each}
      </div>
    {/if}
    <h2 class="orden-section">Show</h2>
    <div class="card">
      <button
        type="button"
        role="switch"
        class="orden-row line"
        aria-checked={shown.showDone}
        data-todo-show-done
        onclick={() => shown.setShowDone(!shown.showDone)}
      >
        <span>Done todos</span>
        <span class="orden-switch" class:on={shown.showDone} aria-hidden="true"></span>
      </button>
      {#if board}
        <button
          type="button"
          role="switch"
          class="orden-row line"
          aria-checked={shown.anyStart}
          data-todo-any-start
          onclick={() => shown.setAnyStart(!shown.anyStart)}
        >
          <span>Todos that start later</span>
          <span class="orden-switch" class:on={shown.anyStart} aria-hidden="true"></span>
        </button>
      {/if}
    </div>
    <h2 class="orden-section" id="todo-label">Label</h2>
    <div class="card" role="radiogroup" aria-labelledby="todo-label">
      {@render pick('All labels', label === null, () => shown.setLabel(null), { 'data-todo-label': '' })}
      {#each shown.labels as one (one)}
        {@render pick(one, label === one, () => shown.setLabel(one), { 'data-todo-label': one })}
      {/each}
    </div>
  </PhonePage>
</div>

<style>
  .sorting {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .line,
  .pick {
    justify-content: space-between;
  }
  .words {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .pick svg {
    flex: none;
    width: var(--touch-mark);
    height: var(--touch-mark);
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
