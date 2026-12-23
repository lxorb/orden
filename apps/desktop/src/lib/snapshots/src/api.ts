const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
export const SNAPSHOT_MINUTES = [0, 1, 5, 15] as const
export const KEEP_DAYS = [1, 7, 30] as const
export const DEFAULT_MINUTES = 5
export const DEFAULT_DAYS = 7
export function snapshotMinutes(value: unknown): number {
  return SNAPSHOT_MINUTES.find((one) => one === value) ?? DEFAULT_MINUTES
}
export function keepDays(value: unknown): number {
  return KEEP_DAYS.find((one) => one === value) ?? DEFAULT_DAYS
}
export function staleSnapshots(histories: readonly (readonly number[])[], days: number): number[][] {
  const dayOf = (at: number) => Math.floor(at / DAY)
  const newestFirst = (all: Iterable<number>) => [...all].sort((a, b) => b - a)
  const order = newestFirst(new Set(histories.flat().map(dayOf)))
  const [whole, oldest] = [order[1] ?? 0, order[days] ?? 0]
  return histories.map((taken) => {
    const hours = new Set<number>()
    return newestFirst(taken).filter((at) => {
      if (dayOf(at) < oldest) return true
      const hour = Math.floor(at / HOUR)
      const kept = hours.has(hour)
      hours.add(hour)
      return dayOf(at) < whole && kept
    })
  })
}
