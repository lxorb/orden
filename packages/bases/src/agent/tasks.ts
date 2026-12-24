import { NO_PRIORITY } from '@orden/markdown/task-line'
import { type Plain, present } from '../plain'
import type { Row } from '../types'

export function taskOut({ path, anchor, file, task }: Row): Plain {
  const out = { at: `${path}#${anchor?.line ?? 0}:${anchor?.hash ?? ''}`, space: file.space, text: task?.text ?? '' }
  if (!task) return out
  const remind = task.remind.map((one) =>
    'before' in one ? `${one.before}m` : 'at' in one ? `${one.at} ${one.time}` : one.time,
  )
  const said: Plain = {
    status: task.status === ' ' ? undefined : task.status,
    due: task.due,
    scheduled: task.scheduled,
    start: task.start,
    time: task.zone && task.time ? `${task.time} ${task.zone}` : task.time,
    deadline: task.deadline,
    duration: task.duration,
    priority: task.priority < NO_PRIORITY ? task.priority : undefined,
    recurrence: task.recurrence,
    remind: remind.join(', ') || undefined,
    tags: [...task.tags],
    assignee: task.assignee,
    section: task.section.at(-1),
    done: task.completed ?? task.cancelledOn,
    parent: task.parent,
  }
  return { ...out, ...present(Object.entries(said)) }
}
