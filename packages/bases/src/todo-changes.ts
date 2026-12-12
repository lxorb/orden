export const cleanLabel = (label: string): string => label.trim().replace(/\s+/g, ' ')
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
