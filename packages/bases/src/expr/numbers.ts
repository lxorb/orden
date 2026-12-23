import type { Val } from './runtime'

export const numbersOf = (values: readonly Val[]): number[] =>
  values.filter((one): one is number => typeof one === 'number')
export const total = (values: readonly number[]): number => values.reduce((sum, one) => sum + one, 0)
export const average = (values: readonly number[]): number | null =>
  values.length ? total(values) / values.length : null
export function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return average(sorted.slice(sorted.length % 2 ? middle : Math.max(0, middle - 1), middle + 1))
}
export function deviation(values: readonly number[]): number | null {
  const mean = average(values)
  return mean === null ? null : Math.sqrt(total(values.map((one) => (one - mean) ** 2)) / values.length)
}
