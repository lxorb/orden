import { endingOf, type TextEdit } from '@orden/markdown/edits'
import { changedTask, type TaskChange, writeTask } from '@orden/markdown/task-edits'
import { readTask, type TaskFields } from '@orden/markdown/task-line'
import { addDays, civil, dayNumber } from './dates'
import { fewerTimes, nextDate, parseRule, type Rule, ruleText } from './recurrence'
import { countedRule } from './when-done'
import { timesWith, type TodoTimes } from './todo-times'
export { todayOf } from './dates'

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
): (Repeating & Partial<TodoTimes>) | null {
  let past: ReturnType<typeof movedPast> = null
  if (todo.repeat === null || countedRule(todo.repeat).whenDone) return null
  for (let over = tickedOver(todo, today); over && isDone(over.copy); over = tickedOver({ ...todo, ...past }, today)) {
    past = over.next
  }
  return past
}
interface NoteLine {
  text: string
  from: number
}
let lastRead: { note: string; lines: readonly NoteLine[] } | null = null
function linesOf(note: string): readonly NoteLine[] {
  if (lastRead?.note === note) return lastRead.lines
  let from = 0
  const lines = note.split('\n').map((text) => {
    const line = { text: text.replace(/\r$/, ''), from }
    from += text.length + 1
    return line
  })
  lastRead = { note, lines }
  return lines
}
const indentOf = (line: string) => /^[ \t]*/.exec(line)?.[0].length ?? 0
function childrenOf(lines: readonly NoteLine[], at: number, own: number): readonly NoteLine[] {
  let end = at + 1
  for (let index = end; index < lines.length; index++) {
    const text = lines[index]?.text ?? ''
    if (!text.trim()) continue
    if (indentOf(text) <= own) break
    end = index + 1
  }
  return lines.slice(at + 1, end)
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
  const children = childrenOf(lines, line, indentOf(target.text))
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
