export const TODO_LIMITS = { title: 500, description: 8000, labels: 20, label: 50, subtasks: 50 } as const
export const cleanLabel = (label: string): string => label.trim().replace(/\s+/g, ' ')
export function overLimit(todo: {
  readonly title?: string | undefined
  readonly description?: string | undefined
  readonly labels?: readonly string[] | undefined
}): string | null {
  const most = TODO_LIMITS
  if (todo.title !== undefined && todo.title.length > most.title) return `a title is at most ${most.title} characters`
  if (todo.description !== undefined && todo.description.length > most.description) {
    return `a description is at most ${most.description} characters`
  }
  if (todo.labels !== undefined && todo.labels.length > most.labels) return `a todo has at most ${most.labels} labels`
  if (todo.labels?.some((one) => one.length > most.label)) return `a label is at most ${most.label} characters`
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
