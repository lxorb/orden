<script lang="ts">
  import { registerCommands } from '@orden/contracts'
  import { account } from '../../accounts/src/api'
  import { PhoneBar, PhoneHeader, PushStack } from '../../phone-kit/src/api'
  import { loadSignIn } from '../../sign-in/src/api'
  import { dayIn, startTodos, tickTask, type Todo, todos, type TodoChange } from '../../tasks-model/src/api'
  import { patchTodo, removeTodo, shellWorld, Shown, TodoEditor, TodosBoard, Travel } from '../../tasks-views/src/api'
  import { BottomSheet, SheetMenu, SheetPrompt } from '../../ui-controls/src/api'
  import { closeOnBack, TASKS_MARK, Unloaded } from '../../ui-kit/src/api'
  import { OwnUndo } from '../../undo-toast/src/api'
  import { pageOf, type TodoPage as Page, type TodoScreen, TodoNav, WIDE } from './nav.svelte'
  import type { PhoneHost } from './phone'
  import { followHanded, followPresses, watchPhone } from './phone.svelte'
  import QuickAdd from './QuickAdd.svelte'
  import { followReminders, Reminders } from './remind.svelte'
  import Settings from './Settings.svelte'
  import Sorting from './Sorting.svelte'
  import TodoList from './TodoList.svelte'
  import TodoPage from './TodoPage.svelte'

  const { nav = new TodoNav() }: { nav?: TodoNav } = $props()
  const SCREENS: readonly { id: TodoScreen; label: string; mark: string }[] = [
    { id: 'list', label: 'List', mark: TASKS_MARK },
    { id: 'board', label: 'Board', mark: 'M2 2.5h2.6v8H2zM5.2 2.5h2.6v5.5H5.2zM8.4 2.5H11v7H8.4z' },
  ]
  const SORT_MARK = 'M2 3.5h9M3.5 6.5h6M5 9.5h3'
  startTodos()
  const world = shellWorld(() => todos.todos)
  const shown = $derived(new Shown(world, nav.screen === 'board' ? 'board' : 'panel'))
  const reminders = new Reminders()
  const GREETED = 2500
  let wide = $state(0)
  const today = $derived(dayIn(world.now()))
  const beside = $derived(wide >= WIDE)
  const signed = $derived(account.token !== null && account.guest === null)
  let asking = $state(account.token === null || account.guest !== null)
  const open = $derived(nav.open === null ? null : todos.todo(nav.open))
  const page = $derived(pageOf(nav, beside))
  const filtered = $derived(shown.filter.label !== null || shown.showDone || shown.travelled !== null)
  let held = $state.raw<Todo | null>(null)
  $effect.pre(() => {
    if (open) held = open
  })
  const host: PhoneHost = {
    add: (words) => nav.add(words),
    open: (id) => {
      nav.show('list')
      nav.openTodo(id)
    },
    tick: (id, seen) => void tickTask(id, true, seen),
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
    const layered = nav.deep && nav.adding === null && !nav.settings
    return closeOnBack(!asking && layered, () => void nav.back())
  })
  $effect(() => (signed ? followHanded(host) : undefined))
  $effect(() => (signed ? followPresses(host) : undefined))
  $effect(() => (signed && account.accountToken ? followReminders(reminders) : undefined))
  $effect(() =>
    signed && todos.openedFor !== undefined
      ? watchPhone(
          () => todos.todos,
          () => today,
          reminders,
        )
      : undefined,
  )
  function back() {
    nav.back()
  }
</script>

<svelte:window bind:innerWidth={wide} />

{#if asking}
  {#await loadSignIn() then { default: SignIn }}
    <SignIn name="Orden Todo" alone={false} onsignedin={() => (asking = false)} />
  {:catch}
    <Unloaded />
  {/await}
{:else}
  <div class="todo" class:beside data-todo-app={nav.screen}>
    <PushStack shown={page} onback={back} name={page ?? ''}>
      {#snippet under()}
        <PhoneHeader title={nav.screen === 'board' ? 'Board' : 'Todos'} onyou={() => (nav.settings = true)}>
          {#snippet actions()}
            <button
              type="button"
              class="orden-glyph sort"
              class:is-on={filtered}
              aria-label={nav.screen === 'board' ? 'Board view' : 'Sort and filter'}
              data-todos-sorting
              onclick={() => (nav.sorting = true)}
            >
              <svg viewBox="0 0 13 13" aria-hidden="true"><path d={SORT_MARK} /></svg>
            </button>
          {/snippet}
        </PhoneHeader>
        {#if shown.travelled !== null}
          <div class="travel"><Travel {shown} /></div>
        {/if}
        <div class="panes">
          {#if nav.screen === 'board'}
            <div class="board"><TodosBoard {shown} bare onopen={(id: string) => nav.openTodo(id)} /></div>
          {:else}
            <TodoList {nav} {shown} />
            {#if beside}
              <aside class="side" aria-label="Todo" data-todos-side>
                {#if open}
                  <TodoEditor
                    todo={open}
                    knownLabels={shown.labels}
                    onchange={(patch: TodoChange) => patchTodo(open.id, patch)}
                    onremove={() => {
                      void removeTodo(open.id)
                      nav.open = null
                    }}
                    onclose={() => (nav.open = null)}
                  />
                {:else}
                  <p class="none">Pick a todo to see it here</p>
                {/if}
              </aside>
            {/if}
          {/if}
        </div>
        <PhoneBar
          tabs={SCREENS}
          on={nav.screen}
          onpick={(id: TodoScreen) => nav.show(id)}
          add="Add a todo"
          onadd={() => nav.add()}
        />
      {/snippet}
      {#snippet over(at: Page)}
        {#if at === 'you'}
          <Settings {nav} {reminders} onrefresh={() => todos.exchange()} onclose={back} />
        {:else if at === 'sorting'}
          <Sorting {shown} board={nav.screen === 'board'} onback={back} />
        {:else if held}
          <TodoPage todo={held} labels={shown.labels} onback={back} />
        {/if}
      {/snippet}
    </PushStack>
    <OwnUndo />
  </div>
  <BottomSheet open={nav.adding !== null} label="Add a todo" onclose={() => (nav.adding = null)}>
    <QuickAdd {nav} {shown} />
  </BottomSheet>
  <SheetMenu />
  <SheetPrompt />
{/if}

<style>
  .todo {
    position: fixed;
    inset: 0 0 var(--keyboard);
    display: flex;
    flex-direction: column;
    padding: var(--inset-top, 0px) var(--inset-right, 0px) var(--inset-bottom, 0px) var(--inset-left, 0px);
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-ui);
    -webkit-font-smoothing: antialiased;
  }
  .beside {
    --float-end: 50%;
  }
  .travel {
    flex: none;
    padding: 0 var(--space-4) var(--space-2);
  }
  .panes {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .board {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .side {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-3) var(--space-4);
    box-shadow: inset 1px 0 var(--line);
  }
  .none {
    margin: var(--space-6) 0 0;
    color: var(--muted-strong);
    text-align: center;
  }
</style>
