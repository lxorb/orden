import { todayOf } from '@orden/bases'
import { region, localDate } from '../../../platform/src/api'

export const dayOf = (at: number): string => todayOf(new Date(at))
export function timeOf(at: number): string {
  return localDate(at, { hour: 'numeric', minute: '2-digit' })
}
export function clockOf(at: number, locale = region()): string {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' })
    .formatToParts(at)
    .filter((part) => part.type !== 'dayPeriod')
    .map((part) => part.value)
    .join('')
    .trim()
}
export function dayLine(at: number, now = Date.now()): string {
  const day = dayOf(at)
  if (day === dayOf(now)) return 'Today'
  if (day === dayOf(now - 24 * 60 * 60 * 1000)) return 'Yesterday'
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear()
  return localDate(at, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}
export interface Later {
  label: string
  at: number
}
function onDay(now: number, days: number, hour: number): number {
  const when = new Date(now)
  when.setDate(when.getDate() + days)
  return when.setHours(hour, 0, 0, 0)
}
export const tomorrowMorning = (now: number): number => onDay(now, 1, 9)
const toMonday = (now: number): number => (8 - new Date(now).getDay()) % 7 || 7
export const mondayMorning = (now: number): number => onDay(now, toMonday(now), 9)
export function laterChoices(now: number): Later[] {
  const evening = onDay(now, 0, 18)
  const choices: Later[] = [{ label: `In ${stretch(1, 'hour')}`, at: now + 60 * 60 * 1000 }]
  if (evening - now >= 2 * 60 * 60 * 1000) choices.push({ label: `Today at ${timeOf(evening)}`, at: evening })
  const tomorrow = tomorrowMorning(now)
  choices.push({ label: `Tomorrow at ${timeOf(tomorrow)}`, at: tomorrow })
  if (toMonday(now) > 1) {
    const week = mondayMorning(now)
    choices.push({ label: `${localDate(week, { weekday: 'long' })} at ${timeOf(week)}`, at: week })
  }
  return choices
}
export function stretch(count: number, unit: 'hour' | 'day' | 'week'): string {
  try {
    return new Intl.NumberFormat(region(), { style: 'unit', unit, unitDisplay: 'long' }).format(count)
  } catch {
    return new Intl.NumberFormat('en', { style: 'unit', unit, unitDisplay: 'long' }).format(count)
  }
}
export function fullTime(at: number): string {
  return localDate(at, { dateStyle: 'full', timeStyle: 'short' })
}
