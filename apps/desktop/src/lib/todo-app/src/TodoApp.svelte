<script lang="ts">
  import { registerCommands } from '@orden/contracts'
  import { account } from '../../accounts/src/api'
  import { loadSignIn } from '../../sign-in/src/api'
  import { TodosBoard, TodosPanel } from '../../tasks-views/src/api'
  import { SheetMenu, SheetPrompt } from '../../ui-controls/src/api'
  import { closeOnBack } from '../../ui-kit/src/api'
  import { OwnUndo } from '../../undo-toast/src/api'
  import { TodoNav } from './nav.svelte'

  const { nav = new TodoNav() }: { nav?: TodoNav } = $props()
  const GREETED = 2500
  const signed = $derived(account.token !== null && account.guest === null)
  let asking = $state(account.token === null || account.guest !== null)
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
  $effect(() => registerCommands('views.', () => Promise.resolve({ 'views.todos': () => nav.show('board') })))
  $effect(() => closeOnBack(!asking && nav.deep, () => void nav.back()))
</script>

{#if asking}
  {#await loadSignIn() then { default: SignIn }}
    <SignIn name="Orden Todo" alone={false} onsignedin={() => (asking = false)} />
  {/await}
{:else}
  <div class="todo" data-todo-app={nav.screen}>
    {#if nav.screen === 'board'}
      <div class="top">
        <button type="button" class="orden-chip back" data-todo-list onclick={() => nav.show('list')}>List</button>
      </div>
      <div class="pane"><TodosBoard /></div>
    {:else}
      <div class="pane"><TodosPanel /></div>
    {/if}
    <OwnUndo />
  </div>
  <SheetMenu />
  <SheetPrompt />
{/if}

<style>
  .todo {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    padding: var(--inset-top, 0px) var(--inset-right, 0px) calc(var(--inset-bottom, 0px) + var(--keyboard, 0px))
      var(--inset-left, 0px);
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-ui);
    -webkit-font-smoothing: antialiased;
  }
  .top {
    flex: none;
    display: flex;
    padding: var(--space-2) var(--space-3) 0;
  }
  .back {
    min-width: var(--touch-target);
    min-height: var(--touch-target);
  }
  .pane {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
</style>
