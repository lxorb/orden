import { dueMoment, hasBegun } from '@orden/bases'
import { dayOf } from '../../platform/src/api'
import type { Todo } from './todo'

export const SORTS = ['deadline', 'priority', 'added', 'title', 'manual'] as const
export type Sort = (typeof SORTS)[number]
export const isSort = (value: unknown): value is Sort =>
  typeof value === 'string' && (SORTS as readonly string[]).includes(value)
export interface Filter {
  readonly label: string | null
  readonly now: string
  readonly done?: boolean
  readonly keep?: readonly string[]
}
export const ALL_LABELS = null
export { dayOf }
export function momentOf(at: number | Date = new Date()): string {
  const date = typeof at === 'number' ? new Date(at) : at
  const two = (count: number) => String(count).padStart(2, '0')
  return `${dayOf(date)}T${two(date.getHours())}:${two(date.getMinutes())}`
}
export const dayIn = (moment: string): string => moment.slice(0, 10)
export const pickedTodos = (todos: readonly Todo[], { label, done = false, keep = [] }: Omit<Filter, 'now'>): Todo[] =>
  todos.filter(
    (one) => (label === ALL_LABELS || one.labels.includes(label)) && (!one.done || done || keep.includes(one.id)),
  )
export const shownTodos = (todos: readonly Todo[], filter: Filter): Todo[] =>
  pickedTodos(todos, filter).filter((one) => hasBegun(one, filter.now))
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })
export const labelsOf = (todos: readonly Todo[]): string[] =>
  [...new Set(todos.flatMap((one) => one.labels))].sort(byName)
const deadlineOrder = (a: Todo, b: Todo): number => {
  const [first, second] = [dueMoment(a), dueMoment(b)]
  if (first === second) return 0
  if (first === null) return 1
  if (second === null) return -1
  return first < second ? -1 : 1
}
const priorityOrder = (a: Todo, b: Todo): number => b.priority - a.priority
const manualOrder = (a: Todo, b: Todo): number => a.order - b.order || a.created - b.created
const ORDERS: Readonly<Record<Sort, (a: Todo, b: Todo) => number>> = {
  deadline: (a, b) => deadlineOrder(a, b) || priorityOrder(a, b),
  priority: (a, b) => priorityOrder(a, b) || deadlineOrder(a, b),
  added: (a, b) => b.created - a.created,
  title: (a, b) => byName(a.title, b.title),
  manual: () => 0,
}
const sortedBy = (sort: Sort) => ORDERS[sort]
export function sortedTodos(todos: readonly Todo[], sort: Sort, keep: readonly string[] = []): Todo[] {
  const finished = (one: Todo) => Number(one.done && !keep.includes(one.id))
  const order = sortedBy(sort)
  return [...todos].sort((a, b) => finished(a) - finished(b) || order(a, b) || manualOrder(a, b))
}
export function keepsSort(todos: readonly Todo[], sort: Sort): boolean {
  const order = sortedBy(sort)
  const finished = (one: Todo) => Number(one.done)
  return todos.every((one, at) => {
    const before = todos[at - 1]
    return !before || (finished(before) - finished(one) || order(before, one)) <= 0
  })
}
interface Group {
  readonly label: string | null
  readonly todos: Todo[]
}
export function groupedByLabel(todos: readonly Todo[]): Group[] {
  const groups = new Map<string, Todo[]>()
  const unlabeled: Todo[] = []
  for (const todo of todos) {
    if (!todo.labels.length) {
      unlabeled.push(todo)
      continue
    }
    for (const label of todo.labels) {
      const held = groups.get(label)
      if (held) held.push(todo)
      else groups.set(label, [todo])
    }
  }
  const out: Group[] = [...groups].sort(([a], [b]) => byName(a, b)).map(([label, held]) => ({ label, todos: held }))
  if (unlabeled.length) out.push({ label: null, todos: unlabeled })
  return out
}
export function nextOrder(todos: readonly Todo[]): number {
  let most = 0
  for (const todo of todos) if (todo.order > most) most = todo.order
  return most + 1
}
export function placedBetween(before: Todo | undefined, after: Todo | undefined): number {
  if (before && after) return (before.order + after.order) / 2
  if (before) return before.order + 1
  if (after) return after.order - 1
  return 1
}
