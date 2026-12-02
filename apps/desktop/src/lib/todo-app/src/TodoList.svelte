<script lang="ts">
  import { Mascot } from '../../mascot/src/api'
  import { sortedTodos, todos } from '../../tasks-model/src/api'
  import { Carrying, openNote, previewed, rowKeys, type Shown, TodoRow, TodoRows } from '../../tasks-views/src/api'
  import { dayWords } from '../../ui-controls/src/api'
  import { pulls, segmented } from '../../ui-kit/src/api'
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
    open: (id) => (id === null ? (nav.open = null) : nav.openTodo(id)),
    move: (id, by) => carrying.step(groupOf(id) ?? '', id, by),
  })
  $effect(() => rows.keep())
  const lists = $derived(groups.map((one) => previewed(one.todos, one.key, carrying.drag)))
</script>

<section class="list" aria-label="Todos" data-todos-phone={nav.view}>
  <div class="views orden-segmented" role="tablist" aria-label="Which todos" use:segmented>
    {#each TABS as one (one.id)}
      <button
        type="button"
        role="tab"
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
                  onopen={() => nav.openTodo(todo.id)}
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
</section>

<style>
  .list {
    flex: 1;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-4) 0;
  }
  .views {
    flex: none;
  }
  .views button {
    padding-inline: var(--space-1);
  }
  .count {
    color: var(--muted);
    font-weight: var(--weight-row);
    font-variant-numeric: tabular-nums;
  }
  .lists {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    margin-inline: calc(-1 * var(--space-4));
    padding: 0 var(--space-4) calc(var(--touch-row) + var(--space-6));
  }
  .lists::before {
    content: '';
    flex: none;
    align-self: center;
    width: var(--space-6);
    height: var(--space-1);
    margin-top: calc(var(--pulled, 0px) - var(--space-5) - var(--space-1));
    border-radius: var(--space-1);
    background: var(--accent);
  }
  .lists:global([data-refreshing])::before {
    animation: pulse var(--dur-slow) var(--ease-out) infinite alternate;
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
    margin: 0 var(--space-1) var(--space-2);
    color: var(--muted-strong);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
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
</style>
