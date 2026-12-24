import type { Val } from './runtime'

const total = (values: readonly number[]): number => values.reduce((sum, one) => sum + one, 0)
const average = (values: readonly number[]): number | null => (values.length ? total(values) / values.length : null)
function middle(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b)
  const half = Math.floor(sorted.length / 2)
  return average(sorted.slice(sorted.length % 2 ? half : Math.max(0, half - 1), half + 1))
}
function deviation(values: readonly number[]): number | null {
  const mean = average(values)
  return mean === null ? null : Math.sqrt(total(values.map((one) => (one - mean) ** 2)) / values.length)
}
export const ofNumbers =
  (reckoned: (values: readonly number[]) => number | null) =>
  (values: readonly Val[]): number | null =>
    reckoned(values.filter((one) => typeof one === 'number'))
export const sum = ofNumbers(total)
export const mean = ofNumbers(average)
export const median = ofNumbers(middle)
export const stddev = ofNumbers(deviation)
