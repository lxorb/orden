import { NO_PRIORITY, type Priority } from '@orden/markdown/task-line'
import type { Row } from '../types'

export class AgentError extends Error {
  constructor(
    readonly code: 'bad_arguments' | 'not_found',
    message: string,
  ) {
    super(message)
    this.name = 'AgentError'
  }
}
export interface TaskOut {
  at: string
  space: string
  text: string
  status?: string
  due?: string
  scheduled?: string
  start?: string
  time?: string
  deadline?: string
  duration?: number
  priority?: number
  recurrence?: string
  remind?: string
  tags?: string[]
  assignee?: string
  section?: string
  done?: string
  parent?: number
}
const priorityOut = (priority: Priority) => (priority < NO_PRIORITY ? priority : undefined)
export function taskOut(row: Row): TaskOut {
  const task = row.task
  const at = `${row.path}#${row.anchor?.line ?? 0}:${row.anchor?.hash ?? ''}`
  const out: TaskOut = { at, space: row.file.space, text: task?.text ?? '' }
  if (!task) return out
  if (task.status !== ' ') out.status = task.status
  const priority = priorityOut(task.priority)
  const remind = task.remind.map((one) =>
    'before' in one ? `${one.before}m` : 'at' in one ? `${one.at} ${one.time}` : one.time,
  )
  const extra: Record<string, unknown> = {
    due: task.due,
    scheduled: task.scheduled,
    start: task.start,
    time: task.zone && task.time ? `${task.time} ${task.zone}` : task.time,
    deadline: task.deadline,
    duration: task.duration,
    priority,
    recurrence: task.recurrence,
    remind: remind.length ? remind.join(', ') : undefined,
    tags: task.tags.length ? [...task.tags] : undefined,
    assignee: task.assignee,
    section: task.section.at(-1),
    done: task.completed ?? task.cancelledOn,
    parent: task.parent,
  }
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined) Object.assign(out, { [key]: value })
  }
  return out
}
