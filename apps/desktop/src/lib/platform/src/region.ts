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
export function dayOf(at: number | Date = new Date()): string {
  const date = typeof at === 'number' ? new Date(at) : at
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}
export function midnightOf(at: number): number {
  const date = new Date(at)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}
export function elapsed(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(whole / 60) % 60
  const hours = Math.floor(whole / 3600)
  const rest = String(whole % 60).padStart(2, '0')
  if (!hours) return `${minutes}:${rest}`
  return `${hours}:${String(minutes).padStart(2, '0')}:${rest}`
}
