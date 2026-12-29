<script module lang="ts">
  import type * as Model from '../../tasks-model/src/api'

  let model = $state.raw<typeof Model | null>(null)
  async function opened(): Promise<typeof Model> {
    const now = await import('../../tasks-model/src/api')
    await now.todos.ready()
    return (model = now)
  }
</script>

<script lang="ts">
  import { runCommand, unawaited } from '@orden/contracts'
  import { onMount } from 'svelte'
  import { fly } from '../../platform/src/api'
  import type { Listed } from './chat-parts'
  import { rise } from './motion'

  const { said }: { said: string } = $props()
  type Task = Listed['tasks'][number]
  function read(text: string): Listed | null {
    try {
      const value: unknown = JSON.parse(text)
      if (typeof value !== 'object' || value === null || !('tasks' in value)) return null
      const { tasks, total } = value as Record<string, unknown>
      if (!Array.isArray(tasks)) return null
      const rows = tasks
        .filter(
          (one): one is Task =>
            typeof one === 'object' &&
            one !== null &&
            typeof (one as Task).at === 'string' &&
            typeof (one as Task).text === 'string',
        )
        .map((one) => (one.repeat && one.due ? { occurrence: one.due, ...one } : one))
      return { tasks: rows, total: typeof total === 'number' ? total : rows.length }
    } catch {
      return null
    }
  }
  const listed = $derived(read(said))
  const opening = opened()
  onMount(() => unawaited(opening))
  const ticked = (one: Task) => model?.todos.ticked(one.at, model.occurrenceSeen(one.occurrence))
  const isDone = (one: Task) => ticked(one) ?? one.status?.toLowerCase() === 'x'
  function tick(one: Task) {
    const done = !isDone(one)
    unawaited(opening.then(({ occurrenceSeen, todos }) => todos.tick(one.at, occurrenceSeen(one.occurrence), done)))
  }
  const when = (one: Task) => [one.due, one.time].filter(Boolean).join(' ')
</script>

{#if listed}
  <div class="tasks" in:fly={rise()}>
    {#each listed.tasks as one, at (at)}
      <div class="task" class:done={isDone(one)}>
        <button
          class={['orden-press', 'box', one.priority && `p${one.priority}`]}
          role="checkbox"
          aria-checked={isDone(one)}
          aria-label="Done"
          disabled={ticked(one) === null}
          onclick={() => tick(one)}
        ></button>
        <button class="orden-press words orden-one-line" onclick={() => void runCommand('views.todos')}
          >{one.text}</button
        >
        {#if when(one)}
          <span class="when">{when(one)}</span>
        {/if}
      </div>
    {:else}
      <span class="none">∅</span>
    {/each}
    {#if listed.total > listed.tasks.length}
      <span class="none">+{listed.total - listed.tasks.length}</span>
    {/if}
  </div>
{/if}

<style>
  .tasks {
    display: flex;
    flex-direction: column;
    gap: var(--space-half);
    font-size: var(--text-sm);
  }
  .task {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .task.done {
    opacity: 0.5;
  }
  .box {
    flex: none;
    width: 14px;
    height: 14px;
    padding: 0;
    border: 1.5px solid var(--muted);
    border-radius: var(--radius-sm);
    background: transparent;
    cursor: pointer;
    transition:
      background var(--dur-instant) var(--ease-out),
      border-color var(--dur-instant) var(--ease-out);
  }
  .box.p1 {
    border-color: var(--canvas-1);
  }
  .box.p2 {
    border-color: var(--canvas-2);
  }
  .box.p3 {
    border-color: var(--canvas-5);
  }
  .task.done .box {
    border-color: var(--accent);
    background: var(--accent);
  }
  .box:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .words {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .task.done .words {
    text-decoration: line-through;
  }
  .when,
  .none {
    flex: none;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
</style>
