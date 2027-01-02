<script lang="ts">
  import type { TypedTodo } from '@orden/bases/language'
  import { columnPatch, priorityTone, startTodos, todos } from '../../tasks-model/src/api'
  import { cubicOut } from 'svelte/easing'
  import { tick, untrack } from 'svelte'
  import { dur, fly, onceHidden, slide } from '../../platform/src/api'
  import { Mascot } from '../../mascot/src/api'
  import { CONTENT_LEAST, Room, viewport } from '../../ui-kit/src/api'
  import { fades } from '../../ui-kit/src/late'
  import { addTodo, type Typing } from './acts'
  import Adder from './Adder.svelte'
  import { columnPreview } from './carrying.svelte'
  import Filters from './Filters.svelte'
  import { away, glides } from './glide.svelte'
  import { shellWorld, Shown } from './shown.svelte'
  import TodoEditor from './TodoEditor.svelte'
  import TodoField from './TodoField.svelte'
  import { edgeScroll, previewed } from './todo-drag.svelte'
  import { rowKeys, TodoRows } from './rows.svelte'
  import TodoRow from './TodoRow.svelte'

  const {
    shown: given,
    bare = false,
    onopen,
  }: { shown?: Shown; bare?: boolean; onopen?: (id: string) => void } = $props()
  startTodos()
  const shown =
    untrack(() => given) ??
    new Shown(
      shellWorld(() => todos.todos),
      'board',
    )
  onceHidden(() => shown.travel(null))
  const EDITOR = 330
  const room = new Room()
  const beside = $derived(room.width >= CONTENT_LEAST + EDITOR)
  let openId = $state<string | null>(null)
  let adding = $state<string | null>(null)
  let columnField = $state<Typing>()
  let columnInput = $state<HTMLInputElement | undefined>()
  const columns = $derived(shown.columns)
  const rows = new TodoRows({
    shown,
    lists: () => columns,
    grouping: () => shown.grouping,
    opened: () => openId,
    open: (id) => (onopen && id !== null ? onopen(id) : (openId = id)),
  })
  const { carrying } = rows
  $effect(() => rows.keep())
  const open = $derived(openId === null ? null : todos.todo(openId))
  const shownColumns = $derived(columnPreview(columns, carrying.drag))
  const lists = $derived(shownColumns.map((column) => previewed(column.todos, column.key, carrying.drag)))
  const laid = $derived(
    lists.map((list, at) => [shownColumns[at]?.key, ...list.map((one) => one.id)].join('\n')).join('\n\n'),
  )
  let row = $state<HTMLElement | null>(null)
  glides(
    () => row,
    ['[data-todos-column]', '[data-todos-column] li'],
    () => laid,
  )
  async function startAdding(key: string) {
    adding = key
    await tick()
    columnInput?.focus()
  }
  const addToColumn = (key: string, read: TypedTodo) =>
    addTodo(shown, read, columnPatch(shown.grouping, key, shown.today) ?? {})
</script>

<div class="board" class:bare data-todos-board>
  {#if !bare}
    <header class="bar orden-tab-head">
      <div class="orden-chips"><Filters {shown} /></div>
      <div class="adder"><Adder {shown} /></div>
    </header>
  {/if}

  <div class="body" class:beside bind:clientWidth={room.width}>
    <div
      class="columns"
      bind:this={row}
      use:rowKeys={rows}
      use:edgeScroll={'x'}
      {@attach viewport.touch && fades()}
      use:carrying.row={(key: string, at: number) => shown.moveColumn(key, at)}
    >
      {#each shownColumns as column, at (column.key)}
        {@const list = lists[at] ?? []}
        <section
          class="column"
          class:is-taking={carrying.drag.spot?.column === column.key && carrying.drag.from !== column.key}
          class:is-lifted={carrying.drag.column === column.key}
          aria-label={column.name}
          data-todos-column
          data-key={column.key}
          use:carrying.area={column.key}
        >
          <h2 use:carrying.head={column.key} title="Drag to move this column">
            <span
              class="name orden-one-line"
              style:color={shown.grouping === 'priority' ? priorityTone(Number(column.key)) : undefined}
            >
              {column.name}
            </span>
            <span class="count">{column.todos.length}</span>
            {#if column.takes}
              <button
                type="button"
                class="plus orden-glyph"
                aria-label={`Add a todo to ${column.name}`}
                title={`Add a todo to ${column.name}`}
                data-todos-column-add
                onclick={() => void startAdding(column.key)}
              >
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg>
              </button>
            {/if}
          </h2>
          {#if adding === column.key}
            <form
              class="column-adder"
              transition:slide={{ duration: dur(160), easing: cubicOut }}
              onsubmit={(event) => {
                event.preventDefault()
                void columnField?.add((read) => addToColumn(column.key, read))
              }}
            >
              <TodoField
                bind:this={columnField}
                bind:input={columnInput}
                {shown}
                placeholder="Add a todo"
                aria-label={`Add a todo to ${column.name}`}
                data-todos-column-field
                onkeydown={(event: KeyboardEvent) => {
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    adding = null
                  }
                }}
                onblur={() => {
                  if (columnField?.empty() ?? true) adding = null
                }}
              />
            </form>
          {/if}
          <ul class="orden-plain-list" use:edgeScroll>
            {#each list as todo (todo.id)}
              <li out:away>
                <TodoRow {todo} column={column.key} {rows} />
              </li>
            {/each}
          </ul>
        </section>
      {:else}
        <div class="empty orden-nothing orden-quiet">
          <Mascot mood="proud" size={32} />
          <p>Nothing to do</p>
        </div>
      {/each}
    </div>
    {#if open}
      <aside
        class="side"
        style:width={beside ? `${EDITOR}px` : undefined}
        in:fly={{ x: 24, duration: dur(200), easing: cubicOut }}
      >
        {#each [open] as one (one.id)}
          <TodoEditor todo={one} {shown} onclose={() => (openId = null)} />
        {/each}
      </aside>
    {/if}
  </div>
</div>

<style>
  .board {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    font-family: var(--font-ui);
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-3);
    align-items: center;
    --head-start: var(--space-3);
    --head-end: var(--space-3);
    padding-block: var(--space-2);
    border-bottom: 1px solid var(--line);
  }
  .adder {
    flex: 1;
    min-width: min(12rem, 100%);
  }
  .body {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
  .body.beside {
    flex-direction: row;
  }
  .columns {
    --todo-card: var(--bg);
    display: flex;
    flex: 1;
    gap: var(--space-3);
    align-items: flex-start;
    min-width: 0;
    overflow: auto;
    padding: var(--space-3);
  }
  :global([data-touch]) .columns {
    scrollbar-width: none;
  }
  :global([data-touch]) .columns::-webkit-scrollbar {
    display: none;
  }
  .bare .columns {
    padding: var(--space-1) var(--space-4) var(--space-4);
  }
  @media (min-height: 30rem) {
    .bare .columns {
      padding-bottom: var(--float-room);
    }
  }
  .column {
    display: flex;
    flex: none;
    flex-direction: column;
    width: 17rem;
    max-height: 100%;
    padding: var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    transition:
      border-color var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out);
  }
  .column.is-taking {
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .column.is-lifted {
    opacity: 0.45;
  }
  h2 {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    min-height: var(--row-height);
    margin: 0 0 var(--space-2);
    padding: 0 var(--space-1) 0 var(--space-2);
    color: var(--text-strong);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    cursor: grab;
  }
  .count {
    min-width: 18px;
    padding: 0 var(--space-1);
    border-radius: var(--radius-pill);
    background: var(--surface-3);
    color: var(--muted-strong);
    font-size: var(--text-xs);
    font-weight: var(--weight-row);
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  :global([data-touch]) .count {
    font-size: var(--text-sm);
  }
  .plus {
    margin-inline-start: auto;
    opacity: 0;
  }
  .column:hover .plus,
  .plus:focus-visible,
  :global([data-touch]) .plus {
    opacity: 1;
  }
  .plus svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
  }
  .column-adder {
    margin: 0 0 var(--space-2);
  }
  ul {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-height: var(--space-6);
    overflow: auto;
  }
  .empty {
    padding: var(--space-5);
  }
  .side {
    flex: none;
    overflow: auto;
    padding: var(--space-3);
    border-top: 1px solid var(--line);
  }
  .beside .side {
    border-top: none;
    border-inline-start: 1px solid var(--line);
  }
</style>
