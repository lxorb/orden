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
  const opening = import('../../tasks-model/src/api').then(async (model) => {
    await model.todos.ready()
    return model
  })
  let model = $state.raw<Awaited<typeof opening> | null>(null)
  onMount(() => unawaited(opening.then((now) => (model = now))))
  const isDone = (one: Task) =>
    model?.todos.ticked(one.at, model.occurrenceSeen(one.occurrence)) ?? one.status?.toLowerCase() === 'x'
  function tick(one: Task) {
    const change = { done: !isDone(one) }
    unawaited(
      opening.then(({ BY_HAND, occurrenceSeen, todos }) =>
        todos.change(BY_HAND, one.at, change, occurrenceSeen(one.occurrence)),
      ),
    )
  }
  const when = (one: Task) => [one.due, one.time].filter(Boolean).join(' ')
</script>

{#if listed}
  <div class="tasks" in:fly={rise()}>
    {#each listed.tasks as one, at (at)}
      <div class="task" class:done={isDone(one)}>
        <button
          class={['box', one.priority && `p${one.priority}`]}
          role="checkbox"
          aria-checked={isDone(one)}
          aria-label="Done"
          onclick={() => tick(one)}
        ></button>
        <button class="words orden-one-line" onclick={() => void runCommand('views.todos')}>{one.text}</button>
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
    gap: 2px;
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
    border-radius: 4px;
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
  .box:active {
    transform: scale(0.9);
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
