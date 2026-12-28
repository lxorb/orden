import type { Result } from '@orden/contracts'
import { momentOf, shownTodos, sortedTodos } from './query'
import { todos } from './start.svelte'
import { NO_LIST } from './store.svelte'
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
export async function addTask(text: string, options: { typed?: boolean } = {}): Promise<Todo | null> {
  const said = text.trim()
  if (!said) return null
  if (options.typed === false) return addEntry({ title: said })
  const [{ parseTodo }, { region }] = await Promise.all([
    import('@orden/bases/language'),
    import('../../platform/src/api'),
  ])
  const read = parseTodo(said, [region()], new Date())
  return addEntry({ ...read, title: read.title.trim() || said })
}
type Entry = TodoPatch & { title: string }
function entered(entry: Entry, id?: string): Promise<Result<Todo>> {
  const { title, description: whole } = titledOf(entry.title)
  const description = fittedDescription([whole, entry.description].filter(Boolean).join('\n\n'))
  return todos.add(NO_LIST, { ...entry, title, description }, id)
}
export async function addEntry(entry: Entry, id?: string): Promise<Todo | null> {
  const made = await entered(entry, id)
  return made.ok ? made.value : null
}
export async function addOnce(title: string, id: string): Promise<boolean> {
  const made = await entered({ title }, id)
  return made.ok || made.error.kind === 'missing'
}
export async function listed(): Promise<{ total: number; tasks: TaskOut[] }> {
  await todos.ready()
  const shown = sortedTodos(shownTodos(todos.todos, { label: null, now: momentOf() }), 'deadline').filter(
    (one) => !one.done,
  )
  return { total: shown.length, tasks: shown.slice(0, 50).map(taskOut) }
}
