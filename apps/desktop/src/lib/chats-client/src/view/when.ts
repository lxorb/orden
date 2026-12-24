import { addDays, weekday } from '@orden/markdown/days'
import { dayOf, daysAgo, instantAt, localDate, region } from '../../../platform/src/api'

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
  const ago = daysAgo(at, now)
  if (ago === 0) return 'Today'
  if (ago === 1) return 'Yesterday'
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
const nineIn = (now: number, days: number): number => instantAt(addDays(dayOf(now), days), '09:00')
export const tomorrowMorning = (now: number): number => nineIn(now, 1)
const toMonday = (now: number): number => (8 - weekday(dayOf(now))) % 7 || 7
export const mondayMorning = (now: number): number => nineIn(now, toMonday(now))
export function laterChoices(now: number): Later[] {
  const evening = instantAt(dayOf(now), '18:00')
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
