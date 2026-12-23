import { asRecord, dayOf, instantAt, isNumber, parsed } from '../../platform/src/api'
import { HOUR } from './days'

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
  const range = RANGES.find((one) => one.id === value.range)?.id ?? old ?? 'day'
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
