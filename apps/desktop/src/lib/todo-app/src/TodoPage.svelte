<script lang="ts">
  import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
  import { occurrenceOf, tickTask, type Todo, type TodoChange } from '../../tasks-model/src/api'
  import { patchTodo, removeTodo, TodoEditor } from '../../tasks-views/src/api'
  import { PhonePage, TICK_MARK } from '../../phone-kit/src/api'
  import { menu } from '../../ui-kit/src/api'

  const {
    todo,
    labels,
    onback,
  }: {
    todo: Todo
    labels: readonly string[]
    onback: () => void
  } = $props()
  function remove() {
    onback()
    void removeTodo(todo.id)
  }
  function more(from: HTMLElement) {
    const box = from.getBoundingClientRect()
    menu.show(
      new MouseEvent('contextmenu', { clientX: box.right, clientY: box.bottom }),
      [{ label: 'Delete', icon: Trash2, danger: true, run: remove }],
      { title: todo.title, opener: from },
    )
  }
</script>

<PhonePage data-todo-page title="Todo" {onback} onmore={more} name="todo">
  {#snippet actions()}
    <button
      type="button"
      class="orden-glyph"
      class:is-on={todo.done}
      aria-label={todo.done ? 'Mark as not done' : 'Mark as done'}
      aria-pressed={todo.done}
      data-todo-done
      onclick={() => void tickTask(todo.id, !todo.done, occurrenceOf(todo))}
    >
      <svg viewBox="0 0 13 13" aria-hidden="true"><path d={TICK_MARK} /></svg>
    </button>
  {/snippet}
  <div class="editing">
    <TodoEditor
      {todo}
      knownLabels={labels}
      bare
      onchange={(patch: TodoChange) => patchTodo(todo.id, patch)}
      onremove={remove}
      onclose={onback}
    />
  </div>
</PhonePage>

<style>
  .editing :global([data-todo-editor]) {
    padding: 0;
    border: none;
    background: none;
    box-shadow: none;
  }
  .editing
    :global(
      [data-todo-editor] :is(button:not(.name *), select, textarea, input:not([type='checkbox'])):not(.is-value *)
    ) {
    min-height: var(--touch-target);
  }
</style>
