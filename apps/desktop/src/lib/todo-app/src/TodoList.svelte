<script lang="ts">
  import { Mascot } from '../../mascot/src/api'
  import { sortedTodos, todos } from '../../tasks-model/src/api'
  import {
    Carrying,
    openNote,
    previewed,
    rowKeys,
    type Shown,
    SORT_NAMES,
    TodoRow,
    TodoRows,
  } from '../../tasks-views/src/api'
  import { dayWords } from '../../ui-controls/src/api'
  import { pulls } from '../../ui-kit/src/api'
  import type { TodoNav, TodoView } from './nav.svelte'
  import { countsOf, groupsOf, pickedTodos } from './views'

  const { nav, shown }: { nav: TodoNav; shown: Shown } = $props()
  const TABS: readonly { id: TodoView; label: string; empty: string }[] = [
    { id: 'today', label: 'Today', empty: 'Nothing left for today' },
    { id: 'upcoming', label: 'Upcoming', empty: 'Nothing coming up' },
    { id: 'all', label: 'All', empty: 'Nothing to do' },
  ]
  const today = $derived(shown.filter.today)
  const label = $derived(shown.filter.label)
  const picked = $derived(
    sortedTodos(
      pickedTodos(todos.todos, { label, done: shown.showDone, keep: shown.lingering }),
      shown.sort,
      shown.lingering,
    ),
  )
  const groups = $derived(groupsOf(picked, nav.view, today))
  const counts = $derived(countsOf(pickedTodos(todos.todos, { label, done: false, keep: [] }), today))
  const tab = $derived(TABS.find((one) => one.id === nav.view) ?? TABS[0])
  const nameOf = (group: { key: string; day: string | null; late: boolean }) =>
    group.late ? 'Overdue' : group.day === null ? '' : dayWords(group.day, today, 'long')
  const listOf = (key: string) => groups.find((one) => one.key === key)?.todos ?? []
  const order = () => groups.flatMap((one) => one.todos)
  const groupOf = (id: string) => groups.find((one) => one.todos.some((todo) => todo.id === id))?.key ?? null
  const carrying: Carrying = new Carrying({
    get shown() {
      return shown
    },
    list: listOf,
    grouping: () => null,
    group: (id) => rows.group(id),
    columnOf: groupOf,
  })
  const rows: TodoRows = new TodoRows({
    get shown() {
      return shown
    },
    order,
    opened: () => nav.open,
    open: (id) => (nav.open = id),
    move: (id, by) => carrying.step(groupOf(id) ?? '', id, by),
  })
  $effect(() => rows.keep())
  const lists = $derived(groups.map((one) => previewed(one.todos, one.key, carrying.drag)))
  const said = $derived(label ?? `By ${SORT_NAMES[shown.sort].toLowerCase()}`)
</script>

<section class="list" aria-label="Todos" data-todos-phone={nav.view}>
  <div class="views" role="tablist" aria-label="Which todos">
    {#each TABS as one (one.id)}
      <button
        type="button"
        role="tab"
        class="view"
        class:on={nav.view === one.id}
        aria-selected={nav.view === one.id}
        data-todos-view={one.id}
        onclick={() => nav.see(one.id)}
      >
        <span>{one.label}</span>
        <span class="count">{counts[one.id]}</span>
      </button>
    {/each}
  </div>
  <div class="tools">
    <button
      type="button"
      class="orden-chip sort"
      class:is-on={label !== null || shown.showDone}
      aria-label="Sort and filter"
      aria-haspopup="dialog"
      data-todos-sorting
      onclick={() => (nav.sorting = true)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
      <span>{said}</span>
    </button>
  </div>
  <div class="lists" data-todos-scroll use:pulls={() => todos.exchange()} use:rowKeys={rows}>
    {#if !groups.length}
      <div class="empty" data-todos-empty>
        <Mascot mood="proud" size={56} />
        <p>{tab?.empty}</p>
        <button type="button" class="orden-button" data-todos-empty-add onclick={() => nav.add()}>Add a todo</button>
      </div>
    {/if}
    {#each groups as group, at (group.key)}
      {@const name = nameOf(group)}
      <section class="group" aria-label={name || undefined} use:carrying.area={group.key}>
        {#if name}
          <h2 class="head" class:late={group.late}>
            <span>{name}</span>
            <span class="count">{group.todos.length}</span>
          </h2>
        {/if}
        <ul class="rows" data-todos-list>
          {#each lists[at] ?? [] as todo (todo.id)}
            <li>
              <div use:carrying.card={{ todo, column: group.key }}>
                <TodoRow
                  {todo}
                  {today}
                  open={nav.open === todo.id}
                  lifted={carrying.drag.carries(todo.id)}
                  ontoggle={(done: boolean) => void rows.tick(todo.id, done)}
                  onopen={() => (nav.open = todo.id)}
                  onmenu={(event: MouseEvent) => rows.menu(event, todo)}
                  onaway={() => void rows.remove([todo.id])}
                  onnote={openNote}
                />
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>
  <button type="button" class="add" aria-label="Add a todo" data-todos-quick onclick={() => nav.add()}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
  </button>
</section>

<style>
  .list {
    position: relative;
    flex: 1;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: calc(var(--inset-top, 0px) + var(--space-3)) var(--space-4) 0;
  }
  .views {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 4px;
    border-radius: 14px;
    background: var(--surface);
  }
  .view {
    flex: 1 1 auto;
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0 var(--space-2);
    padding: 0 var(--space-2);
    border: none;
    border-radius: 10px;
    background: none;
    color: var(--muted-strong);
    font: inherit;
    font-weight: 600;
    -webkit-tap-highlight-color: transparent;
  }
  .view.on {
    background: var(--bg);
    color: var(--text);
    box-shadow: var(--shadow-sm);
  }
  .count {
    color: var(--muted-strong);
    font-size: var(--text-sm);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .tools {
    flex: none;
    display: flex;
  }
  .sort {
    min-height: var(--touch-target);
    max-width: 100%;
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding-inline: var(--space-3);
  }
  .sort span {
    overflow-wrap: anywhere;
  }
  .sort svg {
    flex: none;
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
  .lists {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding-bottom: calc(var(--touch-row) + var(--space-6));
  }
  .lists::before {
    content: '';
    flex: none;
    align-self: center;
    width: 36px;
    height: 4px;
    margin-top: calc(var(--pulled, 0px) - var(--space-4) - 4px);
    border-radius: 2px;
    background: var(--accent);
    opacity: min(1, calc(var(--pulled, 0) / 56));
  }
  .lists:global([data-refreshing])::before {
    animation: pulse 0.9s var(--ease-out) infinite alternate;
  }
  @keyframes pulse {
    to {
      opacity: 0.3;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .lists:global([data-refreshing])::before {
      animation: none;
    }
  }
  .head {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    margin: 0 0 var(--space-2);
    padding: 0 var(--space-1);
    font-size: var(--text-sm);
    font-weight: 650;
    color: var(--muted-strong);
  }
  .head.late {
    color: var(--danger);
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .rows :global(.todo) {
    min-height: var(--touch-row);
  }
  .rows :global(.box) {
    margin: 0;
  }
  .rows :global(.draw) {
    inset: 14px;
    width: 20px;
    height: 20px;
  }
  .rows :global([data-ticked] .todo:not(.done) .tick)::before,
  .rows :global([data-armed][data-swipe='done'] .todo:not(.done) .tick)::before {
    border-color: var(--success);
  }
  .rows :global(.tick.toned:not(:checked))::before {
    border-color: var(--tone);
  }
  .rows :global(.body) {
    min-height: var(--touch-target);
  }
  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    color: var(--muted-strong);
    text-align: center;
  }
  .empty p {
    margin: 0;
  }
  .empty button {
    min-height: var(--touch-target);
  }
  .add {
    position: absolute;
    right: var(--space-4);
    bottom: var(--space-4);
    width: var(--touch-row);
    height: var(--touch-row);
    display: grid;
    place-items: center;
    border: none;
    border-radius: 50%;
    background: var(--accent);
    color: var(--accent-ink);
    box-shadow: var(--shadow-lg);
    -webkit-tap-highlight-color: transparent;
  }
  .add svg {
    width: 26px;
    height: 26px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.2;
    stroke-linecap: round;
  }
</style>
