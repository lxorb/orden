import { addDays, addMonths, civil, isoOf, pad, todayOf, weekday } from '@orden/markdown/days'
import type { Rule } from '../recurrence'
import type { Grammar } from './grammar'
import { bare, longestAt, type Word } from './words'

export interface Clock {
  today: string
  time: string
}
const timeOf = (hours: number, minutes: number) => `${pad(hours)}:${pad(minutes)}`
export const clockOf = (now: Date): Clock => ({
  today: todayOf(now),
  time: timeOf(now.getHours(), now.getMinutes()),
})
interface SaidDay {
  end: number
  day: string
}
interface SaidTime {
  end: number
  time: string
  guessed?: boolean
}
function weekdayFrom(today: string, day: number, fromToday: boolean): string {
  const ahead = (day - weekday(today) + 7) % 7
  return addDays(today, ahead === 0 && !fromToday ? 7 : ahead)
}
const monthStart = (today: string, ahead: number) => addMonths(`${today.slice(0, 8)}01`, ahead)
const YEARS_TO_LEAP = 8
function comingDate(today: string, month: number, day: number, year?: number): string | null {
  const from = year ?? Number(today.slice(0, 4))
  for (let next = from; next <= (year ?? from + YEARS_TO_LEAP); next++) {
    const iso = isoOf(next, month, day)
    if (civil(iso) && (year !== undefined || iso >= today)) return iso
  }
  return null
}
function countOf(word: Word | undefined, g: Grammar): number | undefined {
  const key = bare(word)
  return /^\d{1,3}$/.test(key) ? Number(key) : g.numbers.get(key)
}
const AFTER: Record<Rule['unit'], (today: string, count: number) => string> = {
  day: addDays,
  week: (today, count) => addDays(today, count * 7),
  month: addMonths,
  year: (today, count) => addMonths(today, count * 12),
}
export function dayAt(words: readonly Word[], at: number, g: Grammar, clock: Clock, free = false): SaidDay | null {
  const { today } = clock
  const key = bare(words[at])
  if (key === '') return null
  const said = (count: number, day: string): SaidDay => ({ end: at + count, day })
  const saturday = weekdayFrom(today, 6, true)
  if (g.today.includes(key)) return said(1, today)
  if (g.tomorrow.includes(key)) return said(1, addDays(today, 1))
  if (g.yesterday.includes(key)) return said(1, addDays(today, -1))
  const dayAfter = longestAt(words, at, g.dayAfter)
  if (dayAfter) return said(dayAfter, addDays(today, 2))
  const monthEnd = longestAt(words, at, g.endOfMonth)
  if (monthEnd) return said(monthEnd, addDays(monthStart(today, 1), -1))
  const weekend = longestAt(words, at, g.weekend)
  if (weekend) return said(weekend, weekday(today) === 0 ? today : saturday)
  const next = bare(words[at + 1])
  if (g.next.has(key) || g.coming.has(key)) {
    const day = g.weekdays.get(next)
    if (day !== undefined) return said(2, weekdayFrom(today, day, g.coming.has(key)))
    if (!g.next.has(key)) return null
    if (g.week.has(next)) return said(2, weekdayFrom(today, 1, false))
    if (g.weekends.has(next)) return said(2, weekday(today) === 0 ? saturday : addDays(saturday, 7))
    if (g.month.has(next)) return said(2, monthStart(today, 1))
    return g.year.has(next) ? said(2, `${Number(today.slice(0, 4)) + 1}-01-01`) : null
  }
  const day = g.weekdays.get(key)
  if (day !== undefined && (free || !g.shortDays.has(key) || g.context.has(bare(words[at - 1])))) {
    if (g.next.has(next) && g.week.has(bare(words[at + 2])))
      return said(3, addDays(weekdayFrom(today, 1, false), (day + 6) % 7))
    return said(1, weekdayFrom(today, day, true))
  }
  if (g.within.has(key)) {
    const count = countOf(words[at + 1], g)
    const unit = g.units.get(bare(words[at + 2]))
    return count !== undefined && unit ? said(3, AFTER[unit](today, count)) : null
  }
  return writtenDate(words, at, g, today)
}
function writtenDate(words: readonly Word[], at: number, g: Grammar, today: string): SaidDay | null {
  const key = words[at]?.key ?? ''
  if (civil(key)) return { end: at + 1, day: key }
  const numeric = /^(\d{1,2})(?:\/(\d{1,2})(?:\/(\d{2}|\d{4}))?|\.(\d{1,2})\.(\d{2}|\d{4})?)$/.exec(key)
  if (numeric) {
    const [first, second] = [Number(numeric[1]), Number(numeric[2] ?? numeric[4])]
    const [day, month] = numeric[2] && g.monthFirst ? [second, first] : [first, second]
    const year = Number(numeric[3] ?? numeric[5] ?? NaN)
    const date = comingDate(today, month, day, year < 100 ? 2000 + year : year || undefined)
    return date === null ? null : { end: at + 1, day: date }
  }
  const named = g.months.get(bare(words[at]))
  const of = named === undefined && bare(words[at + 1]) === 'of' ? 1 : 0
  const month = named ?? g.months.get(bare(words[at + 1 + of]))
  const dayWord = words[named === undefined ? at : at + 1]?.key ?? ''
  const day = Number(g.ordinal.exec(dayWord)?.[1] ?? (/^\d{1,2}$/.test(dayWord) ? dayWord : 0))
  if (day < 1 || month === undefined) return null
  const end = at + 2 + of
  const year = /^\d{4}$/.test(words[end]?.key ?? '') ? Number(words[end]?.key) : undefined
  const date = comingDate(today, month, day, year)
  return date === null ? null : { end: year ? end + 1 : end, day: date }
}
const CLOCK = /^(\d{1,2})(?:([:.])(\d{2}))?(a\.?m\.?|p\.?m\.?)?$/
function timeAt(words: readonly Word[], at: number, g: Grammar, asked: boolean): SaidTime | null {
  const named = g.times.get(bare(words[at]))
  if (named) return { end: at + 1, time: named }
  const [, written = '', mark, past, glued] = CLOCK.exec(words[at]?.key ?? '') ?? []
  const next = bare(words[at + 1])
  const meridiem = g.meridiem.get(glued?.replace(/\./g, '') ?? next)
  const [hours, minutes] = [Number(written), Number(past ?? 0)]
  if (!written || minutes > 59 || (glued && !meridiem)) return null
  if (meridiem) {
    if (hours < 1 || hours > 12) return null
    return { end: at + (glued ? 1 : 2), time: timeOf((hours % 12) + (meridiem === 'pm' ? 12 : 0), minutes) }
  }
  const oclock = g.oclock.has(next)
  if (hours > 23 || !(mark === ':' || oclock || asked)) return null
  if (!mark && !oclock && /^[1-7]$/.test(written))
    return { end: at + 1, time: timeOf(hours + 12, minutes), guessed: true }
  return { end: at + (oclock ? 2 : 1), time: timeOf(hours, minutes) }
}
export function timeInPart(words: readonly Word[], at: number, g: Grammar, part: string): SaidTime | null {
  const said = askedTime(words, at, g)
  if (!said) return null
  const [hours = 0, minutes = 0] = said.time.split(':').map(Number)
  if (part >= '12') return { end: said.end, time: timeOf(hours < 12 ? hours + 12 : hours, minutes) }
  return said.guessed ? { end: said.end, time: timeOf(hours - 12, minutes) } : said
}
export function askedTime(words: readonly Word[], at: number, g: Grammar): SaidTime | null {
  if (g.timeWords.has(bare(words[at]))) return timeAt(words, at + 1, g, true)
  const part = g.dayWords.has(bare(words[at])) ? g.partsOfDay.get(bare(words[at + 1])) : undefined
  return part ? { end: at + 2, time: part } : timeAt(words, at, g, false)
}
function askedDay(words: readonly Word[], at: number, g: Grammar, clock: Clock): SaidDay | null {
  if (g.dayWords.has(bare(words[at]))) {
    if (g.partsOfDay.has(bare(words[at + 1]))) return null
    const day = dayAt(words, at + 1, g, clock, true) ?? monthDayAt(words, at + 1, g, clock.today)
    if (day) return day
  }
  return dayAt(words, at, g, clock)
}
function monthDayAt(words: readonly Word[], at: number, g: Grammar, today: string): SaidDay | null {
  const from = g.articles.has(bare(words[at])) ? at + 1 : at
  const written = g.ordinal.exec(words[from]?.key ?? '')?.[1]
  for (let ahead = 0; written && ahead < 12; ahead++) {
    const day = monthStart(today, ahead).slice(0, 8) + written.padStart(2, '0')
    if (civil(day) && day >= today) return { end: from + 1, day }
  }
  return null
}
export function clockedDay(
  words: readonly Word[],
  at: number,
  g: Grammar,
  clock: Clock,
): (SaidDay & { time?: string }) | null {
  const day = askedDay(words, at, g, clock)
  if (day) return { ...day, ...askedTime(words, day.end, g) }
  const by = g.deadlineWords.has(bare(words[at])) ? 1 : 0
  const time = askedTime(words, at + by, g)
  const later = time && askedDay(words, time.end, g, clock)
  return later && { time: time.time, ...later }
}
