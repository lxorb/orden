import type { DateValue } from './types'

const DAY = 86_400_000
export function civil(iso: string): { year: number; month: number; day: number } | null {
  const [, year = 0, month = 0, day = 0] = (/^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) ?? []).map(Number)
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month) ? { year, month, day } : null
}
export const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()
export const pad = (value: number, width = 2): string => String(value).padStart(width, '0')
export const isoOf = (year: number, month: number, day: number): string => `${pad(year, 4)}-${pad(month)}-${pad(day)}`
const isoAt = (date: Date) => isoOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
const dayNumbers = new Map<string, number>()
const MOST_DAYS = 20_000
export function dayNumber(iso: string): number {
  const known = dayNumbers.get(iso)
  if (known !== undefined) return known
  const parts = civil(iso)
  const days = parts ? Date.UTC(parts.year, parts.month - 1, parts.day) / DAY : NaN
  if (dayNumbers.size >= MOST_DAYS) dayNumbers.clear()
  dayNumbers.set(iso, days)
  return days
}
export const fromDayNumber = (days: number): string => isoAt(new Date(days * DAY))
export const addDays = (iso: string, days: number): string => fromDayNumber(dayNumber(iso) + days)
export function addMonths(iso: string, months: number): string {
  const parts = civil(iso)
  if (!parts) return iso
  const index = parts.year * 12 + parts.month - 1 + months
  const year = Math.floor(index / 12)
  const month = index - year * 12 + 1
  return isoOf(year, month, Math.min(parts.day, daysInMonth(year, month)))
}
export const weekday = (iso: string): number => (((dayNumber(iso) + 4) % 7) + 7) % 7
export function wallMs({ iso, time = '' }: DateValue): number {
  const [hours = 0, minutes = 0, seconds = 0] = time.split(':').map(Number)
  const millis = Number((/\.(\d{1,3})/.exec(time)?.[1] ?? '').padEnd(3, '0'))
  return dayNumber(iso) * DAY + ((hours * 60 + minutes) * 60 + Math.floor(seconds)) * 1000 + millis
}
export function msOf(value: DateValue, zone?: string): number {
  const offset = offsetOf(value)
  return offset === null ? wallMs(value) : wallOf(wallMs(value) - offset, zone)
}
export const onClock = (value: DateValue, zone?: string): DateValue =>
  value.zone && value.time ? dateAt(msOf(value, zone)) : value
export function rewritten(was: DateValue, edited: DateValue, zone?: string): DateValue {
  const offset = offsetOf(was)
  if (offset === null || !was.zone || !edited.time || edited.zone) return edited
  return { ...dateAt(instantOf(wallMs(edited), zone) + offset), zone: was.zone }
}
function instantOf(wall: number, zone?: string): number {
  let guess = wall
  for (let tries = 0; tries < 3; tries++) guess = wall - (wallOf(guess, zone) - guess)
  return guess
}
export function dateAt(ms: number, dateOnly = false): DateValue {
  const date = new Date(ms)
  const iso = isoAt(date)
  if (dateOnly) return { kind: 'date', iso }
  const millis = date.getUTCMilliseconds()
  const time = [date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()].map((one) => pad(one)).join(':')
  return { kind: 'date', iso, time: millis ? `${time}.${pad(millis, 3)}` : time }
}
const clocks = new Map<string, Intl.DateTimeFormat | null>()
function clockIn(zone: string): Intl.DateTimeFormat | null {
  const known = clocks.get(zone)
  if (known !== undefined) return known
  let clock: Intl.DateTimeFormat | null
  try {
    clock = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    })
  } catch {
    clock = null
  }
  clocks.set(zone, clock)
  return clock
}
export function wallOf(epochMs: number, zone?: string): number {
  const millis = ((epochMs % 1000) + 1000) % 1000
  const clock = zone ? clockIn(zone) : null
  if (!clock) {
    const date = new Date(epochMs)
    const time = [date.getHours(), date.getMinutes(), date.getSeconds(), millis] as const
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), ...time)
  }
  const parts = Object.fromEntries(clock.formatToParts(epochMs).map((part) => [part.type, Number(part.value)]))
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = parts
  return Date.UTC(year, month - 1, day, hour, minute, second, millis)
}
function offsetOf({ time, zone }: DateValue): number | null {
  if (!time || !zone) return null
  if (zone === 'Z' || zone === 'UTC') return 0
  const [, sign, hours, minutes] = /^([+-])(\d{2}):?(\d{2})$/.exec(zone) ?? []
  return sign ? (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000 : null
}
const WRITTEN = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/
export function readDate(text: string): DateValue | null {
  const [, iso = '', hours, minutes = '00', seconds = '00', fraction = '', zone] = WRITTEN.exec(text.trim()) ?? []
  if (!civil(iso)) return null
  if (hours === undefined) return { kind: 'date', iso }
  const time = `${hours.padStart(2, '0')}:${minutes}:${seconds}${fraction}`
  return zone ? { kind: 'date', iso, time, zone } : { kind: 'date', iso, time }
}
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const monthName = (month: number): string => MONTHS[month - 1] ?? ''
export const weekdayName = (day: number): string => WEEKDAYS[day] ?? ''
export function ordinal(value: number): string {
  const teen = value % 100 >= 11 && value % 100 <= 13
  return `${value}${(teen ? undefined : ['th', 'st', 'nd', 'rd'][value % 10]) ?? 'th'}`
}
const dayOfYear = (at: Date) => dayNumber(isoAt(at)) - dayNumber(isoOf(at.getUTCFullYear(), 1, 1)) + 1
const isoWeek = (at: Date) => Math.ceil(dayOfYear(new Date(at.getTime() + (3 - ((at.getUTCDay() + 6) % 7)) * DAY)) / 7)
const hours12 = (at: Date) => at.getUTCHours() % 12 || 12
const TOKENS: Record<string, (at: Date) => string | number> = {
  YYYY: (at) => pad(at.getUTCFullYear(), 4),
  YY: (at) => pad(at.getUTCFullYear() % 100),
  MMMM: (at) => monthName(at.getUTCMonth() + 1),
  MMM: (at) => monthName(at.getUTCMonth() + 1).slice(0, 3),
  MM: (at) => pad(at.getUTCMonth() + 1),
  M: (at) => at.getUTCMonth() + 1,
  Do: (at) => ordinal(at.getUTCDate()),
  DDDD: (at) => pad(dayOfYear(at), 3),
  DD: (at) => pad(at.getUTCDate()),
  D: (at) => at.getUTCDate(),
  dddd: (at) => weekdayName(at.getUTCDay()),
  ddd: (at) => weekdayName(at.getUTCDay()).slice(0, 3),
  dd: (at) => weekdayName(at.getUTCDay()).slice(0, 2),
  d: (at) => at.getUTCDay(),
  E: (at) => at.getUTCDay() || 7,
  e: (at) => at.getUTCDay(),
  HH: (at) => pad(at.getUTCHours()),
  H: (at) => at.getUTCHours(),
  hh: (at) => pad(hours12(at)),
  h: hours12,
  mm: (at) => pad(at.getUTCMinutes()),
  m: (at) => at.getUTCMinutes(),
  ss: (at) => pad(at.getUTCSeconds()),
  s: (at) => at.getUTCSeconds(),
  SSS: (at) => pad(at.getUTCMilliseconds(), 3),
  A: (at) => (at.getUTCHours() < 12 ? 'AM' : 'PM'),
  a: (at) => (at.getUTCHours() < 12 ? 'am' : 'pm'),
  WW: (at) => pad(isoWeek(at)),
  W: isoWeek,
  ww: (at) => pad(isoWeek(at)),
  w: isoWeek,
  X: (at) => Math.floor(at.getTime() / 1000),
  x: (at) => at.getTime(),
  Q: (at) => Math.ceil((at.getUTCMonth() + 1) / 3),
}
const TOKEN = new RegExp(`\\[([^\\]]*)\\]|${Object.keys(TOKENS).join('|')}`, 'g')
export function formatDate(value: DateValue, format: string): string {
  const at = new Date(wallMs(value))
  return format.replace(TOKEN, (token, literal?: string) => literal ?? String(TOKENS[token]?.(at) ?? token))
}
export function relative(ms: number, now: number): string {
  const seconds = Math.round(Math.abs(ms - now) / 1000)
  const minutes = Math.round(seconds / 60)
  const hours = Math.round(minutes / 60)
  const days = Math.round(hours / 24)
  const steps: [count: number, below: number, words: string][] = [
    [seconds, 45, 'a few seconds'],
    [seconds, 90, 'a minute'],
    [minutes, 45, `${minutes} minutes`],
    [minutes, 90, 'an hour'],
    [hours, 22, `${hours} hours`],
    [hours, 36, 'a day'],
    [days, 26, `${days} days`],
    [days, 46, 'a month'],
    [days, 320, `${Math.round(days / 30.4375)} months`],
    [days, 548, 'a year'],
  ]
  const words = steps.find(([count, below]) => count < below)?.[2] ?? `${Math.round(days / 365.25)} years`
  return ms <= now ? `${words} ago` : `in ${words}`
}
export const todayOf = (now: Date = new Date()): string => isoOf(now.getFullYear(), now.getMonth() + 1, now.getDate())
