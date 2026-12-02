<script lang="ts">
  import { tick } from 'svelte'
  import { addTodo, type Shown, TodoField, typedPatch, type Typing } from '../../tasks-views/src/api'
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
    const read = field?.taken()
    if (!read) return
    const patch = typedPatch(read)
    const dated = patch.start !== undefined || patch.deadline !== undefined
    const today = shown.filter.today
    await addTodo(
      shown,
      read.title,
      nav.screen === 'list' && nav.view === 'today' && !dated ? { ...patch, deadline: today } : patch,
    )
    nav.adding = null
  }
</script>

<form class="quick" onsubmit={add} data-todos-quick-sheet>
  <h2>Add a todo</h2>
  <label class="orden-field">
    <TodoField
      bind:this={field}
      bind:input
      labels={shown.labels}
      placeholder="Call the dentist tomorrow"
      aria-label="Add a todo"
      data-todos-add
    />
  </label>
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
  label {
    min-height: var(--touch-target);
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
