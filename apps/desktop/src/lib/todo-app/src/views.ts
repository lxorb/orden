import { dayIn, isLate, occurrenceOf, type Todo } from '../../tasks-model/src/api'
import { Shown, type ShownWorld } from '../../tasks-views/src/api'
import type { TodoNav, TodoView } from './nav.svelte'

export interface DayGroup {
  readonly key: string
  readonly day: string | null
  readonly late: boolean
  readonly todos: readonly Todo[]
}
export function inView(todo: Todo, view: TodoView, today: string): boolean {
  if (view === 'all') return true
  const day = occurrenceOf(todo)
  if (day === null) return false
  return view === 'today' ? day <= today : day > today
}
export const shownIn = (world: ShownWorld, nav: TodoNav): Shown =>
  nav.screen === 'board'
    ? new Shown(world, 'board')
    : new Shown(world, 'panel', (todo, now) => inView(todo, nav.view, dayIn(now)))
export function groupsOf(todos: readonly Todo[], view: TodoView, now: string): DayGroup[] {
  const today = dayIn(now)
  if (view === 'all') return todos.length ? [{ key: 'all', day: null, late: false, todos }] : []
  if (view === 'today') {
    const late = todos.filter((one) => isLate(one, now))
    const due = todos.filter((one) => !isLate(one, now))
    return [
      { key: 'late', day: null, late: true, todos: late },
      { key: 'today', day: today, late: false, todos: due },
    ].filter((one) => one.todos.length)
  }
  const days = [...new Set(todos.map((one) => occurrenceOf(one) ?? ''))].sort()
  return days.map((day) => ({
    key: day,
    day: day || null,
    late: false,
    todos: todos.filter((one) => (occurrenceOf(one) ?? '') === day),
  }))
}
export function countsOf(todos: readonly Todo[], today: string): Record<TodoView, number> {
  const open = todos.filter((one) => !one.done)
  return {
    today: open.filter((one) => inView(one, 'today', today)).length,
    upcoming: open.filter((one) => inView(one, 'upcoming', today)).length,
    all: open.length,
  }
}
