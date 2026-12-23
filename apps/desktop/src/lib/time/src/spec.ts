import { asRecord, isNumber, parsed } from '../../platform/src/api'

export const RANGES = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
  { id: 'custom', label: 'Custom' },
] as const
export type Kind = (typeof RANGES)[number]['id']
export interface Spec {
  range: Kind
  from: number | null
  to: number | null
  untracked: boolean
  day: number | null
  timeline: boolean
}
const numberOr = (value: unknown): number | null => (isNumber(value) ? value : null)
export function readSpec(text: string): Spec {
  const value = asRecord(parsed(text))
  const old = value.view === 'reports' || value.view === 'week' ? 'week' : null
  const range = RANGES.find((one) => one.id === value.range)?.id ?? old ?? 'day'
  const from = range === 'custom' ? numberOr(value.from) : null
  const to = range === 'custom' ? numberOr(value.to) : null
  return {
    range: range === 'custom' && (from === null || to === null) ? 'day' : range,
    from,
    to,
    untracked: value.untracked !== false,
    day: numberOr(value.day),
    timeline: value.timeline === true,
  }
}
export const writeSpec = (spec: Spec): string => JSON.stringify(spec)
