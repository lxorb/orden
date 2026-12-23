import { asRecord, dayOf, instantAt, isNumber, parsed } from '../../platform/src/api'
import { HOUR } from './days'

export const RANGES = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
  { value: 'custom', label: 'Custom' },
] as const
export type Kind = (typeof RANGES)[number]['value']
export interface Spec {
  range: Kind
  from: string | null
  to: string | null
  untracked: boolean
  day: string | null
  timeline: boolean
}
const dayHeld = (value: unknown): string | null => (isNumber(value) ? dayOf(value + 12 * HOUR) : null)
const heldDay = (day: string | null): number | null => (day === null ? null : instantAt(day))
export function readSpec(text: string): Spec {
  const value = asRecord(parsed(text))
  const old = value.view === 'reports' || value.view === 'week' ? 'week' : null
  const range = RANGES.find((one) => one.value === value.range)?.value ?? old ?? 'day'
  const from = range === 'custom' ? dayHeld(value.from) : null
  const to = range === 'custom' ? dayHeld(value.to) : null
  return {
    range: range === 'custom' && (from === null || to === null) ? 'day' : range,
    from,
    to,
    untracked: value.untracked !== false,
    day: dayHeld(value.day),
    timeline: value.timeline === true,
  }
}
export const writeSpec = (spec: Spec): string =>
  JSON.stringify({ ...spec, from: heldDay(spec.from), to: heldDay(spec.to), day: heldDay(spec.day) })
