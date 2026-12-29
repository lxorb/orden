import { endingOf, type TextEdit } from '@orden/markdown/edits'
import { changedTask, type TaskChange, writeTask } from '@orden/markdown/task-edits'
import { readTask, type TaskFields } from '@orden/markdown/task-line'
import { addDays, civil, dayNumber } from '@orden/markdown/days'
import { fewerTimes, nextDate, parseRule, type Rule, ruleText } from './recurrence'
import { countedRule } from './when-done'
import { childrenOf, linesOf, type NoteLine } from './task-hash'
import { timesWith, type TodoTimes } from './todo-times'

const DATES = ['due', 'scheduled', 'deadline', 'start'] as const
type Repeated = Pick<TaskFields, (typeof DATES)[number] | 'recurrence' | 'remind'>
function referenceOf(task: Repeated, rule: Rule): string | undefined {
  const dates = DATES.flatMap((field) => task[field] ?? [])
  return dates.find((one) => nextDate(rule, one, addDays(one, -1)) === one) ?? dates[0]
}
function pinned(rule: Rule, reference = ''): Rule | null {
  if (rule.whenDone || (rule.unit !== 'month' && rule.unit !== 'year')) return null
  if (rule.monthDays.length || rule.weekdays.length) return null
  const { month = 0, day = 0 } = civil(reference) ?? {}
  if (day <= 28) return null
  const months = rule.unit === 'month' || rule.months.length ? rule.months : [month]
  return { ...rule, months, monthDays: [day] }
}
function nextOccurrence(task: Repeated, today: string): Repeated | null {
  const said = task.recurrence ?? ''
  const rule = parseRule(said)
  const left = (rule?.count ?? Infinity) - 1
  if (!rule || left < 1) return null
  const reference = referenceOf(task, rule)
  const pin = pinned(rule, reference)
  const from = rule.whenDone ? today : (reference ?? today)
  const date = nextDate(pin ?? rule, from, from > today ? from : today)
  if (!date) return null
  const next: Repeated = {
    recurrence: pin ? ruleText(rule.count ? { ...pin, count: left } : pin) : fewerTimes(said, left),
    remind: task.remind,
  }
  if (!reference) return next
  const days = dayNumber(date) - dayNumber(reference)
  for (const field of DATES) if (task[field]) next[field] = addDays(task[field], days)
  next.remind = task.remind.map((one) => ('at' in one ? { ...one, at: addDays(one.at, days) } : one))
  return next
}
interface Repeating {
  readonly repeat: string
  readonly start: string | null
  readonly deadline: string | null
}
export function nextRepeat({ repeat, start, deadline }: Repeating, today: string): Repeating | null {
  const task: Repeated = { recurrence: repeat, remind: [] }
  if (deadline) task.deadline = deadline
  if (start) task.start = start
  else if (!deadline) task.start = today
  const next = nextOccurrence(task, today)
  return next && { repeat: next.recurrence ?? repeat, start: next.start ?? null, deadline: next.deadline ?? null }
}
const COPY_ID_MOST = 64
export function doneCopyId(
  todo: { readonly id: string; readonly start: string | null; readonly deadline: string | null },
  today: string,
): string {
  const day = todo.deadline ?? todo.start ?? today
  return `${todo.id.slice(0, COPY_ID_MOST - day.length - 1)}-${day}`
}
export function tickedOver(
  todo: TodoTimes & { readonly id: string; readonly repeat: string | null },
  today: string,
): { copy: string; next: Repeating & Partial<TodoTimes> } | null {
  const next = todo.repeat === null ? null : nextRepeat({ ...todo, repeat: todo.repeat }, today)
  return next && { copy: doneCopyId(todo, today), next: timesWith(next, todo) }
}
export function movedPast(
  todo: Parameters<typeof tickedOver>[0],
  isDone: (copy: string) => boolean,
  today: string,
): { next: Repeating & Partial<TodoTimes>; last: string | null } | null {
  const { repeat, start, deadline } = todo
  let next: (Repeating & Partial<TodoTimes>) | null = null
  if (repeat === null || countedRule(repeat).whenDone) return null
  for (;;) {
    const at = { ...todo, ...next }
    const copy = doneCopyId(at, today)
    if (!isDone(copy)) return next && { next, last: null }
    const over = tickedOver(at, today)
    if (!over) return { next: next ?? { repeat, start, deadline }, last: copy }
    next = over.next
  }
}
const OPEN: TaskChange = { status: ' ', completed: null, cancelledOn: null }
const written = ({ text, from }: NoteLine, change: TaskChange): TextEdit[] =>
  writeTask(text, change).map((edit) => ({ ...edit, from: edit.from + from, to: edit.to + from }))
export function tick(note: string, line: number, today: string): TextEdit[] {
  const lines = linesOf(note)
  const target = lines[line]
  const task = target && readTask(target.text)
  if (!task) return []
  if (task.done || task.cancelled) return written(target, OPEN)
  const { from } = target
  const to = from + target.text.length
  const drops = task.onCompletion === 'delete'
  const next = nextOccurrence(task, today)
  if (!next && drops) return [{ from, to: lines[line + 1]?.from ?? to, insert: '' }]
  const children = childrenOf(lines, line)
  const edits: TextEdit[] = []
  if (next) {
    const moved = [...DATES, 'recurrence', 'remind'] as const
    const changed = moved.filter((field) => JSON.stringify(next[field]) !== JSON.stringify(task[field]))
    const again = Object.fromEntries(changed.map((field) => [field, next[field]]))
    const nextLine = changedTask(target.text, { ...OPEN, ...again, block: null })
    if (drops) return [{ from, to, insert: nextLine }]
    const insert = [nextLine, ...repeatedChildren(children)].map((text) => text + endingOf(note)).join('')
    edits.push({ from, to: from, insert })
  }
  edits.push(...written(target, { done: true }))
  for (const child of children) {
    const fields = readTask(child.text)
    if (fields && !fields.done && !fields.cancelled) edits.push(...written(child, { done: true }))
  }
  return edits
}
function repeatedChildren(children: readonly NoteLine[]): string[] {
  const firstTask = children.findIndex(({ text }) => readTask(text))
  return children.flatMap(({ text }, at) =>
    readTask(text) ? changedTask(text, OPEN) : firstTask === -1 || at < firstTask ? text : [],
  )
}
