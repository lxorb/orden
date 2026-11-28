<script lang="ts">
  import { registerCommands } from '@orden/contracts'
  import { account } from '../../accounts/src/api'
  import { loadSignIn } from '../../sign-in/src/api'
  import { startTodos, tickTask, type Todo, todos, type TodoPatch } from '../../tasks-model/src/api'
  import { patchTodo, removeTodo, shellWorld, Shown, TodoEditor, TodosBoard } from '../../tasks-views/src/api'
  import { BottomSheet, SheetMenu, SheetPrompt } from '../../ui-controls/src/api'
  import { closeOnBack, longPress } from '../../ui-kit/src/api'
  import { OwnUndo } from '../../undo-toast/src/api'
  import { type TodoScreen, TodoNav, WIDE } from './nav.svelte'
  import type { PhoneHost } from './phone'
  import { followHanded, followPresses, Reminders, watchPhone } from './phone.svelte'
  import QuickAdd from './QuickAdd.svelte'
  import Settings from './Settings.svelte'
  import Sorting from './Sorting.svelte'
  import TodoList from './TodoList.svelte'

  const { nav = new TodoNav() }: { nav?: TodoNav } = $props()
  const SCREENS: readonly { id: TodoScreen; label: string; mark: string }[] = [
    { id: 'list', label: 'List', mark: 'M4.5 6.5h2M9.5 6.5h10M4.5 12h2M9.5 12h10M4.5 17.5h2M9.5 17.5h10' },
    { id: 'board', label: 'Board', mark: 'M4.5 5h4.5v14H4.5zM10.8 5h4.5v9h-4.5zM17 5h2.5v11.5H17z' },
  ]
  startTodos()
  const shown = new Shown(shellWorld(() => todos.todos))
  const reminders = new Reminders()
  const GREETED = 2500
  let wide = $state(0)
  let tipped = $state<string | null>(null)
  let untip: ReturnType<typeof setTimeout> | undefined
  function tip(label: string) {
    clearTimeout(untip)
    tipped = label
    untip = setTimeout(() => (tipped = null), 1500)
  }
  const beside = $derived(wide >= WIDE)
  const signed = $derived(account.token !== null && account.guest === null)
  let asking = $state(account.token === null || account.guest !== null)
  const open = $derived(nav.open === null ? null : todos.todo(nav.open))
  let held = $state<Todo | null>(null)
  $effect.pre(() => {
    if (open) held = open
  })
  const host: PhoneHost = {
    add: (words) => nav.add(words),
    open: (id) => {
      nav.show('list')
      nav.open = id
    },
    tick: (id) => void tickTask(id, true),
    go: (to) => (to === 'list' || to === 'board' ? nav.show(to) : nav.see(to)),
  }
  $effect(() => {
    if (!signed) asking = true
  })
  $effect(() => {
    if (!signed || !asking) return
    const timer = setTimeout(() => (asking = false), GREETED)
    return () => clearTimeout(timer)
  })
  $effect(() => {
    if (signed && account.settling) account.settled()
  })
  $effect(() => {
    if (nav.open !== null && todos.openedFor !== undefined && !open) nav.open = null
  })
  $effect(() => registerCommands('views.', () => Promise.resolve({ 'views.todos': () => nav.show('board') })))
  $effect(() => {
    const layered = nav.screen !== 'list' || nav.view !== 'today' || (beside && nav.open !== null)
    return closeOnBack(!asking && layered, () => void nav.back())
  })
  $effect(() => (signed ? followHanded(host) : undefined))
  $effect(() => (signed ? followPresses(host) : undefined))
  $effect(() =>
    signed
      ? watchPhone(
          () => todos.todos,
          () => shown.filter.today,
          reminders,
        )
      : undefined,
  )
</script>

<svelte:window bind:innerWidth={wide} />

{#snippet editor(here: Todo)}
  <div class="editing" data-todos-sheet>
    <TodoEditor
      todo={here}
      knownLabels={shown.labels}
      onchange={(patch: TodoPatch) => patchTodo(here.id, patch)}
      onremove={() => {
        void removeTodo(here.id)
        nav.open = null
      }}
      onclose={() => (nav.open = null)}
    />
  </div>
{/snippet}

{#if asking}
  {#await loadSignIn() then { default: SignIn }}
    <SignIn name="Orden Todo" alone={false} onsignedin={() => (asking = false)} />
  {/await}
{:else}
  <div class="todo" class:beside data-todo-app={nav.screen}>
    <div class="panes">
      {#if nav.screen === 'board'}
        <div class="board"><TodosBoard /></div>
      {:else}
        <TodoList {nav} {shown} />
        {#if beside}
          <aside class="side" aria-label="Todo" data-todos-side>
            {#if open}
              {@render editor(open)}
            {:else}
              <p class="none">Pick a todo to see it here</p>
            {/if}
          </aside>
        {/if}
      {/if}
    </div>
    <nav class="bar" aria-label="Screens" data-todo-tabs>
      {#each SCREENS as one (one.id)}
        <button
          type="button"
          class="tab"
          class:on={nav.screen === one.id}
          aria-label={one.label}
          aria-current={nav.screen === one.id ? 'page' : undefined}
          data-tab={one.id}
          use:longPress={() => tip(one.label)}
          onclick={() => nav.show(one.id)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={one.mark} /></svg>
        </button>
      {/each}
      <button
        type="button"
        class="tab"
        aria-label="Settings"
        aria-haspopup="dialog"
        data-tab="settings"
        use:longPress={() => tip('Settings')}
        onclick={() => (nav.settings = true)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"
          ><path d="M5 7h9M18 7h1M5 12h2M11 12h8M5 17h7M16 17h3M16 5v4M9 10v4M14 15v4" /></svg
        >
      </button>
    </nav>
    {#if tipped}<span class="tip" role="tooltip">{tipped}</span>{/if}
    <OwnUndo />
  </div>
  <BottomSheet
    open={!beside && nav.screen === 'list' && open !== null}
    label={open?.title ?? 'Todo'}
    onclose={() => (nav.open = null)}
  >
    {#if held}{@render editor(held)}{/if}
  </BottomSheet>
  <BottomSheet open={nav.adding !== null} label="Add a todo" onclose={() => (nav.adding = null)}>
    <QuickAdd {nav} {shown} />
  </BottomSheet>
  <BottomSheet open={nav.sorting} label="Sort and filter" onclose={() => (nav.sorting = false)}>
    <Sorting {shown} />
  </BottomSheet>
  <BottomSheet open={nav.settings} label="Settings" onclose={() => (nav.settings = false)}>
    <Settings {reminders} onrefresh={() => todos.exchange()} onclose={() => (nav.settings = false)} />
  </BottomSheet>
  <SheetMenu />
  <SheetPrompt />
{/if}

<style>
  .todo {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-ui);
    -webkit-font-smoothing: antialiased;
  }
  .panes {
    flex: 1;
    min-height: 0;
    display: flex;
    padding-inline: var(--inset-left, 0px) var(--inset-right, 0px);
  }
  .board {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding-top: var(--inset-top, 0px);
    overflow: hidden;
  }
  .side {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    padding: calc(var(--inset-top, 0px) + var(--space-3)) var(--space-4) var(--space-4);
    box-shadow: inset 1px 0 var(--line);
  }
  .none {
    margin: var(--space-6) 0 0;
    color: var(--muted-strong);
    text-align: center;
  }
  .editing :global([data-todo-editor]) {
    border: none;
    box-shadow: none;
    padding: 0;
    background: none;
  }
  .editing :global([data-todo-editor] button),
  .editing :global([data-todo-editor] select),
  .editing :global([data-todo-editor] textarea),
  .editing :global([data-todo-editor] input:not([type='checkbox'])) {
    min-height: var(--touch-target);
  }
  .editing :global([data-todo-editor] button) {
    min-width: var(--touch-target);
  }
  .todo :global(input.orden-checkbox),
  .editing :global(input.orden-checkbox) {
    flex: none;
    width: var(--touch-target);
    height: var(--touch-target);
    margin: 0;
    border: none !important;
    background: none !important;
    transform: none;
  }
  .todo :global(input.orden-checkbox)::before,
  .editing :global(input.orden-checkbox)::before {
    content: '';
    position: absolute;
    inset: 13px;
    border: 2px solid var(--muted-strong);
    border-radius: 6px;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      background var(--dur-fast) var(--ease-out);
  }
  .todo :global(input.orden-checkbox:checked)::before,
  .editing :global(input.orden-checkbox:checked)::before {
    border-color: var(--accent);
    background: var(--accent);
  }
  .todo :global(input.orden-checkbox:checked)::after,
  .editing :global(input.orden-checkbox:checked)::after {
    inset-inline-start: 20px;
    top: 16px;
    width: 6px;
    height: 11px;
  }
  .bar {
    flex: none;
    display: flex;
    justify-content: space-around;
    padding: var(--space-1) max(var(--space-4), var(--inset-left, 0px)) max(var(--space-2), var(--inset-bottom, 0px));
    background: var(--bg);
    box-shadow: inset 0 1px var(--line);
  }
  .tab {
    flex: 1;
    min-width: var(--touch-target);
    min-height: 52px;
    display: grid;
    place-items: center;
    border: none;
    background: none;
    color: var(--muted-strong);
    -webkit-tap-highlight-color: transparent;
  }
  .tab svg {
    width: 26px;
    height: 26px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .tab:active svg {
    transform: scale(0.88);
  }
  .tab.on {
    color: var(--accent);
  }
  .tip {
    position: fixed;
    left: 50%;
    bottom: calc(var(--inset-bottom, 0px) + 72px);
    translate: -50% 0;
    padding: var(--space-1) var(--space-3);
    border-radius: 10px;
    background: var(--text);
    color: var(--bg);
    font-size: var(--text-sm);
    font-weight: 600;
    pointer-events: none;
  }
</style>
