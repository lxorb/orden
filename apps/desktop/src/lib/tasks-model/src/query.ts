import { byDeadline, byPriority, doneLast, hasBegun, isOverdue } from '@orden/bases'
import { clockOf, dayOf } from '../../platform/src/api'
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
export const momentOf = (at: number | Date = new Date()): string => `${dayOf(at)}T${clockOf(at)}`
export const dayIn = (moment: string): string => moment.slice(0, 10)
export const isLate = (todo: Todo, now: string): boolean => !todo.done && isOverdue(todo, now)
export const pickedTodos = (todos: readonly Todo[], { label, done = false }: Pick<Filter, 'label' | 'done'>): Todo[] =>
  todos.filter((one) => (label === ALL_LABELS || one.labels.includes(label)) && (!one.done || done))
export type Takes = (todo: Todo, now: string) => boolean
export function shownTodos(todos: readonly Todo[], filter: Filter, takes: Takes = hasBegun): Todo[] {
  const fitting = new Set(pickedTodos(todos, filter).filter((one) => takes(one, filter.now)))
  return todos.filter((one) => fitting.has(one) || filter.keep?.includes(one.id))
}
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })
export const labelsOf = (todos: readonly Todo[]): string[] =>
  [...new Set(todos.flatMap((one) => one.labels))].sort(byName)
const ORDERS: Readonly<Record<Sort, (a: Todo, b: Todo) => number>> = {
  deadline: byDeadline,
  priority: byPriority,
  added: (a, b) => b.created - a.created,
  title: (a, b) => byName(a.title, b.title),
  manual: () => 0,
}
export function sortedTodos(
  todos: readonly Todo[],
  sort: Sort,
  keep: readonly string[] = [],
  titleOf = (one: Todo) => one.title,
): Todo[] {
  const order = sort === 'title' ? (a: Todo, b: Todo) => byName(titleOf(a), titleOf(b)) : ORDERS[sort]
  return [...todos].sort(doneLast(order, (one) => one.done && !keep.includes(one.id)))
}
export function keepsSort(todos: readonly Todo[], sort: Sort): boolean {
  const order = ORDERS[sort]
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
export function placedBetween(before: Todo | undefined, after: Todo | undefined): number {
  if (before && after) return (before.order + after.order) / 2
  if (before) return before.order + 1
  if (after) return after.order - 1
  return 1
}
