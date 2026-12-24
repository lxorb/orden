import { dayOf, localDate } from '../../platform/src/api'

export function when(stamp: number, dateStyle: 'short' | 'medium', now = new Date()): string {
  const at = new Date(stamp)
  return dayOf(at) === dayOf(now)
    ? localDate(at, { timeStyle: 'short' })
    : localDate(at, { dateStyle, timeStyle: 'short' })
}
interface Step {
  value: number
  unit: Intl.RelativeTimeFormatUnit
}
const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const STEPS = [
  [MINUTE, SECOND, 'second'],
  [HOUR, MINUTE, 'minute'],
  [DAY, HOUR, 'hour'],
  [Infinity, DAY, 'day'],
] as const
export function relativeStep(elapsed: number): Step {
  const [, size, unit] = STEPS.find(([most]) => elapsed < most) ?? STEPS[3]
  return { value: 0 - Math.max(0, Math.round(elapsed / size)), unit }
}
const formats = new Map<string, Intl.RelativeTimeFormat>()
export function agoShort(at: number, language: string, now = Date.now()): string {
  let format = formats.get(language)
  if (!format) {
    try {
      format = new Intl.RelativeTimeFormat(language, { numeric: 'auto', style: 'narrow' })
    } catch {
      format = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'narrow' })
    }
    formats.set(language, format)
  }
  const step = relativeStep(now - at)
  return format.format(step.value, step.unit)
}
