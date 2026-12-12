export const TODO_LIMITS = { title: 500, description: 8000, labels: 20, label: 50, subtasks: 50 } as const
export const cleanLabel = (label: string): string => label.trim().replace(/\s+/g, ' ')
interface Limited {
  readonly title?: string | undefined
  readonly description?: string | undefined
  readonly labels?: readonly string[] | undefined
}
export function overLimit(todo: Limited, was: Limited = {}): string | null {
  const most = TODO_LIMITS
  const longer = (now: number, before: number | undefined, limit: number) => now > limit && now > (before ?? 0)
  if (todo.title !== undefined && longer(todo.title.length, was.title?.length, most.title)) {
    return `a title is at most ${most.title} characters`
  }
  if (todo.description !== undefined && longer(todo.description.length, was.description?.length, most.description)) {
    return `a description is at most ${most.description} characters`
  }
  const kept = (labels: readonly string[] | undefined) =>
    labels && [...new Set(labels.map(cleanLabel))].filter((one) => one !== '').length
  if (todo.labels !== undefined && longer(kept(todo.labels) ?? 0, kept(was.labels), most.labels)) {
    return `a todo has at most ${most.labels} labels`
  }
  const before = was.labels?.map(cleanLabel)
  if (todo.labels?.some((one) => one.length > most.label && !before?.includes(one))) {
    return `a label is at most ${most.label} characters`
  }
  return null
}
export function labelsChanged(
  now: readonly string[],
  change: {
    readonly labels?: readonly string[]
    readonly add?: readonly string[]
    readonly remove?: readonly string[]
  },
): string[] {
  const gone = (change.remove ?? []).map(cleanLabel)
  const kept = (change.labels ?? now).map(cleanLabel).filter((one) => !gone.includes(one))
  return [...new Set([...kept, ...(change.add ?? []).map(cleanLabel)])].filter((one) => one !== '')
}
export const occurrenceOf = (todo: {
  readonly start: string | null
  readonly deadline: string | null
}): string | null => todo.deadline ?? todo.start
export const otherOccurrence = (day: string | null): string =>
  `the todo ${day ? `is on ${day} now, not on` : 'has no date now, not'} the date this tick was for`
export const TICK_NOT_AGAIN = 'do not tick it again with the old date'
