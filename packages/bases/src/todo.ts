import { dueMoment, type TodoTimes, todoTimes } from './todo-times'

type Fields = Readonly<Record<string, unknown>>
export const PRIORITIES = [0, 1, 2, 3] as const
export type Priority = (typeof PRIORITIES)[number]
export const isPriority = (value: unknown): value is Priority => PRIORITIES.some((one) => one === value)
interface Subtask {
  readonly id: string
  readonly title: string
  readonly done: boolean
}
export interface Todo extends TodoTimes {
  readonly id: string
  readonly title: string
  readonly description: string
  readonly labels: readonly string[]
  readonly priority: Priority
  readonly done: boolean
  readonly doneAt: number | null
  readonly subtasks: readonly Subtask[]
  readonly repeat: string | null
  readonly order: number
  readonly created: number
}
const KIND = 'todo'
export const textsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []
function subtaskOf(value: string): Subtask[] {
  try {
    const { id, title, done } = Object(JSON.parse(value)) as Fields
    return typeof id === 'string' && typeof title === 'string' ? [{ id, title, done: done === true }] : []
  } catch {
    return []
  }
}
export const subtaskTexts = (subtasks: readonly Subtask[]): string[] =>
  subtasks.map(({ id, title, done }) => JSON.stringify({ id, title, done }))
export function todoOf(id: string, fields: Fields): Todo | null {
  const { title, description, priority, done, doneAt, repeat, order, created } = fields
  if (fields.kind !== KIND || fields.gone === true || typeof title !== 'string') return null
  return {
    id,
    title,
    description: typeof description === 'string' ? description : '',
    labels: textsIn(fields.labels),
    ...todoTimes(fields),
    priority: isPriority(priority) ? priority : 0,
    done: done === true,
    doneAt: done === true && typeof doneAt === 'number' ? doneAt : null,
    subtasks: textsIn(fields.subtasks).flatMap(subtaskOf),
    repeat: typeof repeat === 'string' && repeat.trim() !== '' ? repeat : null,
    order: typeof order === 'number' ? order : 0,
    created: typeof created === 'number' ? created : 0,
  }
}
export const newTodoId = (): string => `t${crypto.randomUUID().replace(/-/g, '').slice(0, 15)}`
export const newTodo = <Given extends Fields>(given: Given, others: readonly Todo[], now: number) => ({
  kind: KIND,
  description: '',
  labels: [],
  start: null,
  deadline: null,
  priority: 0,
  done: false,
  subtasks: [],
  repeat: null,
  order: others.reduce((most, one) => Math.max(most, one.order), 0) + 1,
  ...given,
  created: now,
  doneAt: null,
})
export const doneCopy = <Of extends Fields>(todo: Of, now: number) => ({
  ...todo,
  kind: KIND,
  done: true,
  doneAt: now,
  repeat: null,
  gone: false,
  created: now,
})
export const allOpen = (subtasks: readonly Subtask[]): Subtask[] => subtasks.map((one) => ({ ...one, done: false }))
type Order = (one: Todo, other: Todo) => number
const dueKey = (todo: Todo): string => dueMoment(todo) ?? '~'
const dueOrder: Order = (one, other) => Number(dueKey(one) > dueKey(other)) - Number(dueKey(one) < dueKey(other))
const priorityOrder: Order = (one, other) => other.priority - one.priority
export const byDeadline: Order = (one, other) => dueOrder(one, other) || priorityOrder(one, other)
export const byPriority: Order = (one, other) => priorityOrder(one, other) || dueOrder(one, other)
export const doneLast =
  (order: Order, isDone = (one: Todo) => one.done): Order =>
  (one, other) =>
    Number(isDone(one)) - Number(isDone(other)) ||
    order(one, other) ||
    one.order - other.order ||
    one.created - other.created
