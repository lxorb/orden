import { localDate } from '../../../platform/src/api'
import { mondayMorning, tomorrowMorning } from './when'

const MINUTE = 60_000
const NEAR = 6 * 24 * 60 * MINUTE
export interface RemindTime {
  label: string
  at: number
}
export function remindTimes(now: Date): RemindTime[] {
  const here = now.getTime()
  return [
    { label: 'In 30 min', at: here + 30 * MINUTE },
    { label: 'In 1 hour', at: here + 60 * MINUTE },
    { label: 'In 3 hours', at: here + 180 * MINUTE },
    { label: 'Tomorrow at 9:00', at: tomorrowMorning(here) },
    { label: 'Monday at 9:00', at: mondayMorning(here) },
  ]
}
export function remindWords(at: number, now = Date.now()): string {
  return localDate(
    at,
    Math.abs(at - now) < NEAR
      ? { weekday: 'short', hour: 'numeric', minute: '2-digit' }
      : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' },
  )
}
