import { localDate } from '../../../platform/src/api'

const MINUTE = 60_000
const MORNING = 9
const NEAR = 6 * 24 * 60 * MINUTE
export interface RemindTime {
  label: string
  at: number
}
function morningAfter(now: Date, days: number): number {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, MORNING)
  return day.getTime()
}
export function remindTimes(now: Date): RemindTime[] {
  const here = now.getTime()
  const toMonday = (8 - now.getDay()) % 7 || 7
  return [
    { label: 'In 30 min', at: here + 30 * MINUTE },
    { label: 'In 1 hour', at: here + 60 * MINUTE },
    { label: 'In 3 hours', at: here + 180 * MINUTE },
    { label: 'Tomorrow at 9:00', at: morningAfter(now, 1) },
    { label: 'Monday at 9:00', at: morningAfter(now, toMonday) },
  ]
}
export function atOf(iso: string, clock: string): number | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  const time = /^(\d{1,2}):(\d{2})$/.exec(clock)
  if (!day || !time) return null
  const at = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), Number(time[1]), Number(time[2]))
  return Number.isNaN(at.getTime()) ? null : at.getTime()
}
export function remindWords(at: number, now = Date.now()): string {
  return localDate(
    at,
    Math.abs(at - now) < NEAR
      ? { weekday: 'short', hour: 'numeric', minute: '2-digit' }
      : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' },
  )
}
