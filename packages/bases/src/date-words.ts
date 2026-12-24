import { civil, isoOf, todayOf } from '@orden/markdown/days'
import { DAYS_DE, DAYS_EN, MONTHS_DE, MONTHS_EN } from './day-names'

export interface DateWordOptions {
  lang?: string
  today?: string
}
const DAYS = new Map([...DAYS_EN, ...DAYS_DE])
const MONTHS = new Map([...MONTHS_EN, ...MONTHS_DE])
const WORDS: [RegExp, string][] = [
  [/^(today|tod|heute)$/, 'today()'],
  [/^(tomorrow|tmr|tom|morgen)$/, 'today() + "1d"'],
  [/^(yesterday|gestern)$/, 'today() - "1d"'],
  [/^(now|jetzt)$/, 'now()'],
]
const UNITS: [RegExp, string][] = [
  [/^(hours?|hrs?|h|stunden?|std)$/, 'h'],
  [/^(minutes?|mins?|m|minuten?)$/, 'm'],
  [/^(days?|d|tage?n?)$/, 'd'],
  [/^(weeks?|w|wochen?)$/, 'w'],
  [/^(months?|monate?n?)$/, 'M'],
  [/^(years?|jahre?n?)$/, 'y'],
]
const saidBy = (table: readonly [RegExp, string][], words: string) =>
  table.find(([pattern]) => pattern.test(words))?.[1]
export function weekdayFrom(day: number, fromToday: boolean): string {
  const ahead = `(${day || 7} - number(today().format("E")) + 7) % 7`
  return fromToday ? `today() + duration((${ahead}) + "d")` : `today() + duration(((${ahead}) || 7) + "d")`
}
export function dateWords(words: string, options: DateWordOptions): string | null {
  const text = words.trim().toLowerCase().replace(/\s+/g, ' ')
  const known = saidBy(WORDS, text)
  if (known) return known
  if (civil(text)) return `date("${text}")`
  const [, sign, count, unitSaid = '', back] = /^(?:in )?([+-]?)(\d+) ([a-zäö]+)( ago| her)?$/.exec(text) ?? []
  const unit = saidBy(UNITS, unitSaid)
  if (unit) return `${/[hm]/.test(unit) ? 'now()' : 'today()'} ${sign === '-' || back ? '-' : '+'} "${count}${unit}"`
  const nextDay = DAYS.get(/^(?:next|nächsten?|naechsten?) ([a-zäö]+)$/.exec(text)?.[1] ?? '')
  if (nextDay !== undefined) return weekdayFrom(nextDay, false)
  const day = DAYS.get(text)
  if (day !== undefined) return weekdayFrom(day, true)
  const thisYear = (options.today ?? todayOf()).slice(0, 4)
  const dated = (said = thisYear, month: number, day: number) => {
    const year = Number(said)
    const iso = isoOf(year < 100 ? 2000 + year : year, month, day)
    return civil(iso) && `date("${iso}")`
  }
  const named =
    /^(?:([a-zäö]+)\.? (\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th|\.)? ([a-zäö]+)\.?)(?:,? (\d{4}))?$/.exec(text)
  if (named) {
    const date = dated(named[5], MONTHS.get(named[1] ?? named[4] ?? '') ?? 0, Number(named[2] ?? named[3]))
    if (date) return date
  }
  const numeric = /^(\d{1,2})[./](\d{1,2})\.?(?:[./](\d{2,4}))?$/.exec(text)
  if (!numeric) return null
  const [first, second] = [Number(numeric[1]), Number(numeric[2])]
  return options.lang === 'en-US' ? dated(numeric[3], first, second) : dated(numeric[3], second, first)
}
