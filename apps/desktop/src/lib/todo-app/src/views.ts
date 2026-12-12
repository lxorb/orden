import { dayIn, isOverdue, occurrenceOf, type Todo } from '../../tasks-model/src/api'
import type { TodoView } from './nav.svelte'

export interface DayGroup {
  readonly key: string
  readonly day: string | null
  readonly late: boolean
  readonly todos: readonly Todo[]
}
export const dayFor = (todo: Todo): string | null => occurrenceOf(todo)
const isLate = (todo: Todo, now: string): boolean => !todo.done && isOverdue(todo, now)
export function inView(todo: Todo, view: TodoView, today: string): boolean {
  if (view === 'all') return true
  const day = dayFor(todo)
  if (day === null) return false
  return view === 'today' ? day <= today : day > today
}
export function groupsOf(todos: readonly Todo[], view: TodoView, now: string): DayGroup[] {
  const today = dayIn(now)
  const held = todos.filter((one) => inView(one, view, today))
  if (view === 'all') return held.length ? [{ key: 'all', day: null, late: false, todos: held }] : []
  if (view === 'today') {
    const late = held.filter((one) => isLate(one, now))
    const due = held.filter((one) => !isLate(one, now))
    return [
      { key: 'late', day: null, late: true, todos: late },
      { key: 'today', day: today, late: false, todos: due },
    ].filter((one) => one.todos.length)
  }
  const days = [...new Set(held.map((one) => dayFor(one) ?? ''))].sort()
  return days.map((day) => ({ key: day, day, late: false, todos: held.filter((one) => dayFor(one) === day) }))
}
export function countsOf(todos: readonly Todo[], today: string): Record<TodoView, number> {
  const open = todos.filter((one) => !one.done)
  return {
    today: open.filter((one) => inView(one, 'today', today)).length,
    upcoming: open.filter((one) => inView(one, 'upcoming', today)).length,
    all: open.length,
  }
}
export function pickedTodos(
  todos: readonly Todo[],
  shown: { label: string | null; done: boolean; keep: readonly string[] },
): Todo[] {
  return todos.filter(
    (one) =>
      (shown.label === null || one.labels.includes(shown.label)) &&
      (!one.done || shown.done || shown.keep.includes(one.id)),
  )
}
