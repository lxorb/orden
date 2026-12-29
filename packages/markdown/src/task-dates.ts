export type DueReads = 'start' | 'deadline'
interface Dated {
  due?: string | undefined
  scheduled?: string | undefined
  start?: string | undefined
  deadline?: string | undefined
}
export const startOf = (task: Dated, due: DueReads = 'start'): string | undefined =>
  task.start ?? (due === 'start' ? task.due : undefined)
export const deadlineOf = (task: Dated, due: DueReads = 'start'): string | undefined =>
  task.deadline ?? (dueIsDeadline(task, due) ? task.due : undefined)
const dueIsDeadline = (task: Dated, due: DueReads): boolean => due === 'deadline' || task.start !== undefined
export const dayOf = (task: Dated, due: DueReads = 'start'): string | undefined =>
  startOf(task, due) ?? task.scheduled ?? deadlineOf(task, due)
export function hasStarted(task: Dated, today: string, due: DueReads = 'start'): boolean {
  const start = startOf(task, due)
  return start === undefined || start <= today
}
export function isLate(task: Dated, today: string, due: DueReads = 'start'): boolean {
  const deadline = deadlineOf(task, due)
  return deadline !== undefined && deadline < today
}
