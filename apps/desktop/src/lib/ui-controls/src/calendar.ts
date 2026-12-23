import { addDays, weekday } from '@orden/bases/dates'
import { dayOf, localDate, region } from '../../platform/src/api'

interface CalendarDay {
  iso: string
  day: number
  inMonth: boolean
}
const two = (count: number) => String(count).padStart(2, '0')
export function dateOf(iso: string): Date | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!parts) return null
  const date = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]), 12)
  return dayOf(date) === iso ? date : null
}
export function weekBounds(iso: string, first: number): { from: string; to: string } {
  const back = (weekday(iso) - first + 7) % 7
  return { from: addDays(iso, -back), to: addDays(iso, 6 - back) }
}
export function monthGrid(iso: string, first: number): CalendarDay[][] {
  const month = iso.slice(0, 7)
  const { from } = weekBounds(`${month}-01`, first)
  const dayAt = (at: number): CalendarDay => {
    const day = addDays(from, at)
    return { iso: day, day: Number(day.slice(8)), inMonth: day.startsWith(month) }
  }
  return Array.from({ length: 6 }, (_, week) => Array.from({ length: 7 }, (_, day) => dayAt(week * 7 + day)))
}
export function weekdayNames(first: number): { short: string; long: string }[] {
  const sunday = new Date(2023, 0, 1, 12)
  return Array.from({ length: 7 }, (_, at) => {
    const date = new Date(sunday)
    date.setDate(1 + ((first + at) % 7))
    return { short: localDate(date, { weekday: 'narrow' }), long: localDate(date, { weekday: 'long' }) }
  })
}
export const monthName = (iso: string): string =>
  localDate(dateOf(iso) ?? new Date(), { month: 'long', year: 'numeric' })
export const dayName = (iso: string): string => localDate(dateOf(iso) ?? new Date(), { dateStyle: 'full' })
const NUMERIC: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit' }
export const dateWords = (iso: string): string => {
  const date = dateOf(iso)
  return date ? localDate(date, NUMERIC) : iso
}
function fieldOrder(): ('day' | 'month' | 'year')[] {
  const parts = new Intl.DateTimeFormat(region(), NUMERIC).formatToParts(new Date(2023, 0, 31, 12))
  return parts.flatMap((part) =>
    part.type === 'day' || part.type === 'month' || part.type === 'year' ? [part.type] : [],
  )
}
export function readDate(typed: string, today = dayOf()): string | null {
  const words = typed.trim()
  if (dateOf(words)) return words
  const numbers = words
    .split(/[^\d]+/)
    .filter(Boolean)
    .map(Number)
  if (numbers.length < 2 || numbers.length > 3) return null
  const order = fieldOrder().filter((one) => numbers.length === 3 || one !== 'year')
  const said: Partial<Record<'day' | 'month' | 'year', number>> = {}
  order.forEach((one, at) => {
    const value = numbers[at]
    if (value !== undefined) said[one] = value
  })
  const thisYear = Number(today.slice(0, 4))
  const year = said.year === undefined ? thisYear : said.year < 100 ? 2000 + said.year : said.year
  const iso = `${String(year).padStart(4, '0')}-${two(said.month ?? 0)}-${two(said.day ?? 0)}`
  return dateOf(iso) ? iso : null
}
export function readClock(typed: string): string | null {
  const words = typed
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/([ap])\.m\.?$/, '$1m')
  const parts = /^(\d{1,2})(?:[:.h]?(\d{2}))?(am|pm|a|p)?$/.exec(words)
  if (!parts) return null
  let hours = Number(parts[1])
  const minutes = parts[2] === undefined ? 0 : Number(parts[2])
  const half = parts[3]?.[0]
  if (half) {
    if (hours < 1 || hours > 12) return null
    hours = (hours % 12) + (half === 'p' ? 12 : 0)
  }
  if (hours > 23 || minutes > 59) return null
  return `${two(hours)}:${two(minutes)}`
}
export function clockWords(clock: string): string {
  const parts = /^(\d{2}):(\d{2})/.exec(clock)
  if (!parts) return clock
  return localDate(new Date(2023, 0, 1, Number(parts[1]), Number(parts[2])), { hour: 'numeric', minute: '2-digit' })
}
export function hourWords(hour: number): string {
  const parts = new Intl.DateTimeFormat(region(), { hour: 'numeric' }).formatToParts(new Date(2023, 0, 1, hour))
  return parts
    .filter((part) => part.type === 'hour' || part.type === 'dayPeriod')
    .map((part) => part.value)
    .join(' ')
}
export const momentShown = (iso: string, clock: string): string =>
  [iso && dateWords(iso), clock && clockWords(clock)].filter(Boolean).join(' ')
const CLOCK_LAST = /^(.+?)[\s,]+(\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?|\d{1,2}\s*[ap]\.?m\.?)$/i
export function readMoment(typed: string): { iso: string; clock: string } | null {
  const parts = CLOCK_LAST.exec(typed.trim())
  const iso = readDate(parts?.[1] ?? typed)
  const clock = parts?.[2] ? readClock(parts[2]) : ''
  return iso === null || clock === null ? null : { iso, clock }
}
export function clockAfter(clock: string, minutes: number): string {
  const parts = /^(\d{2}):(\d{2})/.exec(clock)
  const now = parts ? Number(parts[1]) * 60 + Number(parts[2]) : 0
  const next = (((now + minutes) % 1440) + 1440) % 1440
  return `${two(Math.floor(next / 60))}:${two(next % 60)}`
}
export function dayWords(iso: string, today = dayOf(), long: 'long' | 'short' = 'long'): string {
  const date = dateOf(iso)
  if (!date) return iso
  const away = Math.round((date.getTime() - (dateOf(today)?.getTime() ?? date.getTime())) / 86_400_000)
  if (away === 0) return 'Today'
  if (away === 1) return 'Tomorrow'
  if (away === -1) return 'Yesterday'
  if (away > 1 && away < 7) return localDate(date, { weekday: long })
  const sameYear = iso.slice(0, 4) === today.slice(0, 4)
  return localDate(
    date,
    sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' },
  )
}
export function momentWords(
  iso: string,
  clock: string | null | undefined,
  today = dayOf(),
  long: 'long' | 'short' = 'long',
): string {
  const day = dayWords(iso, today, long)
  return clock ? `${day} ${clockWords(clock)}` : day
}
