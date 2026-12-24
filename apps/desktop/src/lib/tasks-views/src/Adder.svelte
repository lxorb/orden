<script lang="ts">
  import { addTodo, type Typing } from './acts'
  import type { Shown } from './shown.svelte'
  import TodoField from './TodoField.svelte'

  const { shown }: { shown: Shown } = $props()
  let field = $state<Typing>()
</script>

<form
  onsubmit={(event) => {
    event.preventDefault()
    void field?.add((read) => addTodo(shown, read))
  }}
>
  <TodoField bind:this={field} {shown} placeholder="Add a todo" aria-label="Add a todo" data-todos-add>
    <svg class="orden-field-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg>
  </TodoField>
</form>
