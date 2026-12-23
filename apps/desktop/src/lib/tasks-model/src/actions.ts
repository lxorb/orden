import { momentOf, shownTodos, sortedTodos } from './query'
import { openTodos, todos } from './start.svelte'
import { fittedDescription, occurrenceField, titledOf, type Todo, type TodoPatch } from './todo'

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
  const made = await todos.add({ ...read, ...titledOf(read.title.trim() || said) })
  return made.ok ? { id: made.value.id } : null
}
export async function addEntry(entry: TodoPatch & { title: string }): Promise<Todo | null> {
  await openTodos()
  const { title, description: whole } = titledOf(entry.title)
  const description = fittedDescription([whole, entry.description].filter(Boolean).join('\n\n'))
  const made = await todos.add({ ...entry, title, description })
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
