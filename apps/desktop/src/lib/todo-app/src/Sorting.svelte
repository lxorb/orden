<script lang="ts">
  import { SORTS } from '../../tasks-model/src/api'
  import { type Shown, SORT_NAMES } from '../../tasks-views/src/api'

  const { shown }: { shown: Shown } = $props()
  const label = $derived(shown.filter.label)
</script>

<div class="sorting" data-todo-sorting-sheet>
  <h2>Sort and filter</h2>
  <p class="orden-section" id="todo-sort">Sort by</p>
  <div class="picks" role="radiogroup" aria-labelledby="todo-sort">
    {#each SORTS as one (one)}
      <button
        type="button"
        role="radio"
        class="orden-chip pick"
        class:is-on={shown.sort === one}
        aria-checked={shown.sort === one}
        data-todo-sort={one}
        onclick={() => shown.setSort(one)}>{SORT_NAMES[one]}</button
      >
    {/each}
  </div>
  <p class="orden-section" id="todo-label">Label</p>
  <div class="picks" role="radiogroup" aria-labelledby="todo-label">
    <button
      type="button"
      role="radio"
      class="orden-chip pick"
      class:is-on={label === null}
      aria-checked={label === null}
      data-todo-label=""
      onclick={() => shown.setLabel(null)}>All labels</button
    >
    {#each shown.labels as one (one)}
      <button
        type="button"
        role="radio"
        class="orden-chip pick"
        class:is-on={label === one}
        aria-checked={label === one}
        data-todo-label={one}
        onclick={() => shown.setLabel(one)}>{one}</button
      >
    {/each}
  </div>
  <button
    type="button"
    role="switch"
    class="orden-row line"
    aria-checked={shown.showDone}
    data-todo-show-done
    onclick={() => shown.setShowDone(!shown.showDone)}
  >
    <span>Show done</span>
    <span class="knob" class:on={shown.showDone} aria-hidden="true"></span>
  </button>
</div>

<style>
  .sorting {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  h2 {
    margin: 0;
    font-size: 1.125rem;
    font-weight: 650;
  }
  .orden-section {
    margin: var(--space-2) 0 0;
    padding: 0;
  }
  .picks {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .pick {
    min-height: var(--touch-target);
    min-width: var(--touch-target);
    padding-inline: var(--space-3);
    overflow-wrap: anywhere;
  }
  .line {
    min-height: var(--touch-target);
    margin-top: var(--space-2);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .knob {
    position: relative;
    flex: none;
    width: 44px;
    height: 26px;
    border-radius: 13px;
    background: var(--line-strong);
    transition: background var(--dur-fast) var(--ease-out);
  }
  .knob::after {
    content: '';
    position: absolute;
    top: 3px;
    left: 3px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--bg);
    transition: translate var(--dur-fast) var(--ease-out);
  }
  .knob.on {
    background: var(--accent);
  }
  .knob.on::after {
    translate: 18px 0;
  }
</style>
