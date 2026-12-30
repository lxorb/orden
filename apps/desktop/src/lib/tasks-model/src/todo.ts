import {
  cleanLabel,
  isClock,
  isDay,
  isPriority,
  labelsChanged,
  occurrenceOf,
  overLimit,
  type Priority,
  subtaskTexts,
  TICK_NOT_AGAIN,
  type Todo,
  TODO_LIMITS,
} from '@orden/bases'
import { err, failure, ok, type Result } from '@orden/contracts'
import { inboxChangeOf, inboxStamp, type InboxFields, mergedWords } from '@orden/sync-core'

export const PRIORITY_NAMES: Readonly<Record<Priority, string>> = {
  0: 'No priority',
  1: 'Low',
  2: 'Medium',
  3: 'High',
}
export { isPriority, PRIORITIES, type Priority, priorityTone, type Todo } from '@orden/bases'
export type TodoPatch = Partial<Omit<Todo, 'id' | 'created' | 'doneAt'>>
export type TodoChange = TodoPatch | ((now: Todo) => TodoPatch)
export const typedOver =
  (key: 'title' | 'description', from: string, words: string) =>
  (now: Todo): TodoPatch => {
    const both = mergedWords(key, from, words, now[key])
    return both === now[key] ? {} : { [key]: both }
  }
export const occurrenceField = (todo: Pick<Todo, 'start' | 'deadline' | 'repeat'>): { occurrence?: string } =>
  todo.repeat === null ? {} : { occurrence: occurrenceOf(todo) ?? '' }
export const occurrenceSeen = (occurrence: string | undefined): string | null | undefined =>
  occurrence === '' ? null : occurrence
export const LIMITS = TODO_LIMITS
const DESCRIPTION_BYTES = 12_000
const encoder = new TextEncoder()
const bytesOf = (text: string): number => encoder.encode(JSON.stringify(text)).length
function wholeSlice(text: string, end: number): string {
  const code = text.charCodeAt(end - 1)
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? end - 1 : end)
}
function cutToBytes(text: string, most: number): string {
  if (bytesOf(text) <= most) return text
  let low = 0
  let high = text.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (bytesOf(text.slice(0, middle)) <= most) low = middle
    else high = middle - 1
  }
  return wholeSlice(text, low)
}
export const fittedDescription = (text: string): string =>
  cutToBytes(wholeSlice(text, LIMITS.description), DESCRIPTION_BYTES)
export function titledOf(text: string): { title: string; description?: string } {
  if (text.length <= LIMITS.title) return { title: text }
  return {
    title: `${wholeSlice(text, LIMITS.title - 1).trimEnd()}…`,
    description: fittedDescription(text),
  }
}
export { cleanLabel, labelsChanged, occurrenceOf, TICK_NOT_AGAIN }
const DAYS = ['start', 'deadline'] as const
const CLOCKS = ['startTime', 'deadlineTime'] as const
const KEYS = [
  'title',
  'description',
  'labels',
  ...DAYS,
  ...CLOCKS,
  'priority',
  'done',
  'subtasks',
  'repeat',
  'order',
] as const
type Mutable<T> = { -readonly [K in keyof T]: T[K] }
const given = (patch: TodoPatch): Mutable<TodoPatch> =>
  Object.fromEntries(KEYS.filter((key) => patch[key] !== undefined).map((key) => [key, patch[key]]))
export function fieldsOf(patch: TodoPatch): InboxFields {
  const { subtasks, ...fields } = given(patch)
  return { ...fields, ...(subtasks && { subtasks: subtaskTexts(subtasks) }) }
}
const refused = (message: string) => err(failure('tasks-model', 'invalid', message))
export function checkedPatch(patch: TodoPatch, was?: Todo): Result<TodoPatch> {
  const out = given(patch)
  if (out.title !== undefined) out.title = out.title.trim()
  if (out.title === '') return refused('a todo needs a title')
  if (out.labels) out.labels = [...new Set(out.labels.map(cleanLabel).filter((one) => one !== ''))]
  const over = overLimit(out, was)
  if (over) return refused(over)
  const day = DAYS.find((key) => (out[key] ?? null) !== null && !isDay(out[key]))
  if (day) return refused(`${day} must be a day as YYYY-MM-DD`)
  const clock = CLOCKS.find((key) => (out[key] ?? null) !== null && !isClock(out[key]))
  if (clock) return refused(`${clock} must be a time as HH:MM`)
  if (!isPriority(out.priority ?? 0)) return refused('priority is 0, 1, 2 or 3')
  if (out.subtasks) {
    out.subtasks = out.subtasks
      .map((one) => ({ id: one.id, title: one.title.trim(), done: one.done }))
      .filter((one) => one.title !== '')
    if (out.subtasks.length > LIMITS.subtasks) return refused(`a todo has at most ${LIMITS.subtasks} subtasks`)
    if (out.subtasks.some((one) => one.title.length > LIMITS.title)) {
      return refused(`a subtask title is at most ${LIMITS.title} characters`)
    }
  }
  if (out.repeat) out.repeat = out.repeat.trim()
  if (out.repeat === '') out.repeat = null
  if (!Number.isFinite(out.order ?? 0)) return refused('order must be a number')
  return ok(out)
}
export function fitsOneChange(id: string, fields: InboxFields): Result<void> {
  const stamp = inboxStamp(Number.MAX_SAFE_INTEGER, 0, 'x'.repeat(32))
  const stamps = Object.fromEntries(Object.keys(fields).map((key) => [key, stamp]))
  return inboxChangeOf({ id, fields, stamps })
    ? ok(undefined)
    : refused('this todo is too long to keep; shorten its description or subtasks')
}
