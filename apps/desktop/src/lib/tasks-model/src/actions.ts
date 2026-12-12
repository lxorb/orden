import type { Priority as QuickPriority } from '@orden/markdown/task-line'
import { momentOf, shownTodos, sortedTodos } from './query'
import { openTodos, todos } from './start.svelte'
import { fittedDescription, occurrenceField, titledOf, type Priority, type Todo } from './todo'

interface TaskOut {
  at: string
  text: string
  status?: string
  due?: string
  time?: string
  priority?: number
  repeat?: string
  occurrence?: string
}
export function priorityOf(quick: QuickPriority | undefined): Priority {
  if (quick === 1) return 3
  if (quick === 2) return 2
  if (quick === 3) return 1
  return 0
}
const taskOut = (todo: Todo): TaskOut => ({
  at: todo.id,
  text: todo.title,
  ...(todo.done ? { status: 'x' } : {}),
  ...(todo.deadline === null ? {} : { due: todo.deadline }),
  ...(todo.deadlineTime === null ? {} : { time: todo.deadlineTime }),
  ...(todo.priority === 0 ? {} : { priority: 4 - todo.priority }),
  ...(todo.repeat === null ? {} : { repeat: todo.repeat }),
  ...occurrenceField(todo),
})
export async function addTask(text: string, options: { typed?: boolean } = {}): Promise<{ id: string } | null> {
  const said = text.trim()
  if (!said) return null
  await openTodos()
  if (options.typed === false) {
    const made = await todos.add(titledOf(said))
    return made.ok ? { id: made.value.id } : null
  }
  const [{ parseTodo }, { region }] = await Promise.all([
    import('@orden/bases/language'),
    import('../../platform/src/api'),
  ])
  const read = parseTodo(said, [region()], new Date())
  const made = await todos.add({
    ...titledOf(read.title.trim() || said),
    labels: read.labels,
    start: read.start ?? null,
    startTime: read.startTime ?? null,
    deadline: read.deadline ?? null,
    deadlineTime: read.deadlineTime ?? null,
    priority: read.priority ?? 0,
    repeat: read.repeat ?? null,
  })
  return made.ok ? { id: made.value.id } : null
}
export interface Asked {
  readonly text: string
  readonly description?: string
  readonly fields: {
    readonly tags: readonly string[]
    readonly due?: string
    readonly time?: string
    readonly deadline?: string
    readonly deadlineTime?: string
    readonly priority?: QuickPriority
    readonly recurrence?: string
  }
}
export async function addEntry(entry: Asked): Promise<Todo | null> {
  await openTodos()
  const titled = titledOf(entry.text)
  const { due = null, time = null, deadline = null, deadlineTime = null } = entry.fields
  const made = await todos.add({
    title: titled.title,
    description: fittedDescription([titled.description, entry.description].filter(Boolean).join('\n\n')),
    labels: entry.fields.tags,
    start: due,
    startTime: due === null ? null : time,
    deadline,
    deadlineTime: deadline === null ? null : deadlineTime,
    priority: priorityOf(entry.fields.priority),
    repeat: entry.fields.recurrence ?? null,
  })
  return made.ok ? made.value : null
}
export async function tickTask(id: string, done: boolean, seen?: string | null): Promise<boolean> {
  await openTodos()
  return (await todos.update(id, { done }, seen)).ok
}
export async function listed(): Promise<{ total: number; tasks: TaskOut[] }> {
  await openTodos()
  const shown = sortedTodos(shownTodos(todos.todos, { label: null, now: momentOf() }), 'deadline').filter(
    (one) => !one.done,
  )
  return { total: shown.length, tasks: shown.slice(0, 50).map(taskOut) }
}
