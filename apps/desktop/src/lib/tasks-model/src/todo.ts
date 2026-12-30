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
import { isBoolean, isNumber, isRecord, isString } from '../../platform/src/api'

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
type Is<T> = (value: unknown) => value is T
const listOf =
  <T>(is: Is<T>): Is<T[]> =>
  (value): value is T[] =>
    Array.isArray(value) && value.every(is)
const orNull =
  <T>(is: Is<T>): Is<T | null> =>
  (value): value is T | null =>
    value === null || is(value)
const isSubtask: Is<Todo['subtasks'][number]> = (value): value is Todo['subtasks'][number] =>
  isRecord(value) && isString(value.id) && isString(value.title) && isBoolean(value.done)
const FIELDS: { readonly [K in keyof TodoPatch]-?: readonly [is: Is<Todo[K]>, what: string] } = {
  title: [isString, 'text'],
  description: [isString, 'text'],
  labels: [listOf(isString), 'a list of words'],
  start: [orNull(isDay), 'a day as YYYY-MM-DD'],
  deadline: [orNull(isDay), 'a day as YYYY-MM-DD'],
  startTime: [orNull(isClock), 'a time as HH:MM'],
  deadlineTime: [orNull(isClock), 'a time as HH:MM'],
  priority: [isPriority, '0, 1, 2 or 3'],
  done: [isBoolean, 'true or false'],
  subtasks: [listOf(isSubtask), 'a list of subtasks'],
  repeat: [orNull(isString), 'text'],
  order: [isNumber, 'a number'],
}
const KEYS = Object.keys(FIELDS) as (keyof TodoPatch)[]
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
  const wrong = KEYS.find((key) => key in out && !FIELDS[key][0](out[key]))
  if (wrong) return refused(`${wrong} must be ${FIELDS[wrong][1]}`)
  if (out.title !== undefined) out.title = out.title.trim()
  if (out.title === '') return refused('a todo needs a title')
  if (out.labels) out.labels = [...new Set(out.labels.map(cleanLabel).filter((one) => one !== ''))]
  const over = overLimit(out, was)
  if (over) return refused(over)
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
  return ok(out)
}
export function fitsOneChange(id: string, fields: InboxFields): Result<void> {
  const stamp = inboxStamp(Number.MAX_SAFE_INTEGER, 0, 'x'.repeat(32))
  const stamps = Object.fromEntries(Object.keys(fields).map((key) => [key, stamp]))
  return inboxChangeOf({ id, fields, stamps })
    ? ok(undefined)
    : refused('this todo is too long to keep; shorten its description or subtasks')
}
