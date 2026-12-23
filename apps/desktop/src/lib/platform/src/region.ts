import { todayOf } from '@orden/bases/dates'

const dates = new Map<string, Intl.DateTimeFormat>()
const numbers = new Map<string, Intl.NumberFormat>()
let read: { system: string; region: string } | null = null
const NEAREST: Readonly<Record<string, string>> = { gsw: 'de', no: 'nb' }
const engineLocale = (): string => new Intl.DateTimeFormat().resolvedOptions().locale
export function systemLocale(): string {
  const told = (globalThis as { __ORDEN_LANGUAGE__?: unknown }).__ORDEN_LANGUAGE__
  return typeof told === 'string' ? told : engineLocale()
}
export function nearestLanguage(tag: string): string {
  const [first = '', ...rest] = tag.split('-')
  const near = NEAREST[first.toLowerCase()]
  return near ? [near, ...rest].join('-') : tag
}
export function englishFor(system: string): string {
  let country: string | undefined
  try {
    country = new Intl.Locale(system).maximize().region
  } catch {
    country = undefined
  }
  const hourCycle = new Intl.DateTimeFormat(system, { hour: 'numeric' }).resolvedOptions().hourCycle
  const base = country ? `en-${country}` : 'en'
  return hourCycle ? `${base}-u-hc-${hourCycle}` : base
}
function systemRegion(): string {
  const told = (globalThis as { __ORDEN_REGION__?: unknown }).__ORDEN_REGION__
  return typeof told === 'string' ? told : engineLocale()
}
export function region(): string {
  const system = systemRegion()
  if (read?.system !== system) read = { system, region: englishFor(system) }
  return read.region
}
export function localDate(at: Date | number, options: Intl.DateTimeFormatOptions): string {
  const asked = `${region()} ${JSON.stringify(options)}`
  let made = dates.get(asked)
  if (!made) {
    made = new Intl.DateTimeFormat(region(), { ...options, timeZone: options.timeZone ?? 'UTC' })
    dates.set(asked, made)
  }
  return made.format(options.timeZone ? at : +at - new Date(at).getTimezoneOffset() * 60_000)
}
export function localNumber(value: number, options: Intl.NumberFormatOptions = {}): string {
  const asked = `${region()} ${JSON.stringify(options)}`
  let made = numbers.get(asked)
  if (!made) {
    made = new Intl.NumberFormat(region(), options)
    numbers.set(asked, made)
  }
  return made.format(value)
}
export const dayOf = (at: number | Date = new Date()): string => todayOf(new Date(at))
export function clockOf(at: number | Date = new Date()): string {
  const date = new Date(at)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
export const instantAt = (day: string, clock = '00:00'): number => new Date(`${day}T${clock}`).getTime()
export const midnightOf = (at: number): number => instantAt(dayOf(at))
export function elapsed(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(whole / 60) % 60
  const hours = Math.floor(whole / 3600)
  const rest = String(whole % 60).padStart(2, '0')
  if (!hours) return `${minutes}:${rest}`
  return `${hours}:${String(minutes).padStart(2, '0')}:${rest}`
}
