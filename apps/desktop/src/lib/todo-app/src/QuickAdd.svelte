<script lang="ts">
  import { tick } from 'svelte'
  import { addTodo, type Shown, TodoField, type Typing } from '../../tasks-views/src/api'
  import type { TodoNav } from './nav.svelte'

  const { nav, shown }: { nav: TodoNav; shown: Shown } = $props()
  let field = $state<Typing & { put(words: string): void }>()
  let input = $state<HTMLInputElement>()
  let filled: string | null = null
  $effect(() => {
    const words = nav.adding
    if (words === null) {
      filled = null
      return
    }
    if (!field || !input || filled === words) return
    filled = words
    if (words) field.put(words)
    const at = input
    void tick().then(() => at.focus())
  })
  async function add(event: Event) {
    event.preventDefault()
    const start = nav.screen === 'list' && nav.view === 'today' ? shown.today : undefined
    const added = await field?.add((read) => {
      const dated = read.start !== undefined || read.deadline !== undefined
      return addTodo(shown, start === undefined || dated ? read : { ...read, start })
    })
    if (added && field?.empty()) nav.adding = null
  }
</script>

<form class="quick" onsubmit={add} data-todos-quick-sheet>
  <h2>Add a todo</h2>
  <TodoField
    bind:this={field}
    bind:input
    labels={shown.labels}
    placeholder="Call the dentist tomorrow"
    aria-label="Add a todo"
    data-todos-add
  />
  <p class="hint">A day written in words is read, and so are #label and !priority</p>
  <button type="submit" class="orden-button" data-todos-add-go>Add</button>
</form>

<style>
  .quick {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  h2 {
    margin: 0;
    color: var(--text-strong);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
  }
  .hint {
    margin: 0;
    color: var(--muted-strong);
    font-size: var(--text-sm);
  }
  button {
    min-height: var(--touch-target);
  }
</style>
