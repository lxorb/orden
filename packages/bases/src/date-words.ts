import { civil, isoOf, todayOf } from './dates'
import { DAYS_DE, DAYS_EN, MONTHS_DE, MONTHS_EN } from './day-names'

export interface DateWordOptions {
  lang?: string
  today?: string
}
const quote = (text: string) => JSON.stringify(text)
const DAYS = new Map([...DAYS_EN, ...DAYS_DE])
const MONTHS = new Map([...MONTHS_EN, ...MONTHS_DE])
const TODAY = new Set(['today', 'tod', 'heute'])
const TOMORROW = new Set(['tomorrow', 'tmr', 'tom', 'morgen'])
const YESTERDAY = new Set(['yesterday', 'gestern'])
export function weekdayFrom(day: number, fromToday: boolean): string {
  const ahead = `(${day || 7} - number(today().format("E")) + 7) % 7`
  return fromToday ? `today() + duration((${ahead}) + "d")` : `today() + duration(((${ahead}) || 7) + "d")`
}
function spanOf(count: string, unit: string): { text: string; clock: boolean } | null {
  const word = unit.toLowerCase()
  if (/^(hours?|hrs?|h|stunden?|std)$/.test(word)) return { text: `${count}h`, clock: true }
  if (/^(minutes?|mins?|m|minuten?)$/.test(word)) return { text: `${count}m`, clock: true }
  if (/^(days?|d|tage?n?)$/.test(word)) return { text: `${count}d`, clock: false }
  if (/^(weeks?|w|wochen?)$/.test(word)) return { text: `${count}w`, clock: false }
  if (/^(months?|monate?n?)$/.test(word)) return { text: `${count}M`, clock: false }
  if (/^(years?|jahre?n?)$/.test(word)) return { text: `${count}y`, clock: false }
  return null
}
export function dateWords(words: string, options: DateWordOptions): { expression: string; clock: boolean } | null {
  const text = words.trim().toLowerCase().replace(/\s+/g, ' ')
  if (TODAY.has(text)) return { expression: 'today()', clock: false }
  if (TOMORROW.has(text)) return { expression: 'today() + "1d"', clock: false }
  if (YESTERDAY.has(text)) return { expression: 'today() - "1d"', clock: false }
  if (text === 'now' || text === 'jetzt') return { expression: 'now()', clock: true }
  if (civil(text)) return { expression: `date(${quote(text)})`, clock: false }
  const relative = /^(?:in )?([+-]?)(\d+) ([a-zäö]+)(?: ago| her)?$/.exec(text)
  if (relative) {
    const span = spanOf(relative[2] ?? '0', relative[3] ?? '')
    if (span) {
      const back = relative[1] === '-' || / (ago|her)$/.test(text)
      return {
        expression: `${span.clock ? 'now()' : 'today()'} ${back ? '-' : '+'} "${span.text}"`,
        clock: span.clock,
      }
    }
  }
  const next = /^(?:next|nächsten?|naechsten?) ([a-zäö]+)$/.exec(text)
  const nextDay = DAYS.get(next?.[1] ?? '')
  if (nextDay !== undefined) return { expression: weekdayFrom(nextDay, false), clock: false }
  const day = DAYS.get(text)
  if (day !== undefined) return { expression: weekdayFrom(day, true), clock: false }
  const year = Number((options.today ?? todayOf()).slice(0, 4))
  const named =
    /^(?:([a-zäö]+)\.? (\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th|\.)? ([a-zäö]+)\.?)(?:,? (\d{4}))?$/.exec(text)
  if (named) {
    const month = MONTHS.get(named[1] ?? named[4] ?? '')
    const dayOf = Number(named[2] ?? named[3])
    const iso = month ? isoOf(named[5] ? Number(named[5]) : year, month, dayOf) : ''
    if (civil(iso)) return { expression: `date(${quote(iso)})`, clock: false }
  }
  const numeric = /^(\d{1,2})[./](\d{1,2})\.?(?:[./](\d{2,4}))?$/.exec(text)
  if (numeric) {
    const first = Number(numeric[1])
    const second = Number(numeric[2])
    const [dayOf, month] = options.lang === 'en-US' ? [second, first] : [first, second]
    const written = numeric[3] ? Number(numeric[3]) : year
    const iso = isoOf(written < 100 ? 2000 + written : written, month, dayOf)
    if (civil(iso)) return { expression: `date(${quote(iso)})`, clock: false }
  }
  return null
}
