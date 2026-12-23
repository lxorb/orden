import { addDays, addMonths, civil, isoOf, todayOf, weekday } from '../dates'
import type { Rule } from '../recurrence'
import type { Grammar } from './grammar'
import { bare, longestAt, type Word } from './words'

export interface Clock {
  today: string
  minutes: number
}
export const clockOf = (now: Date): Clock => ({
  today: todayOf(now),
  minutes: now.getHours() * 60 + now.getMinutes(),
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
const pad = (value: number) => String(value).padStart(2, '0')
const timeOf = (hours: number, minutes: number) => `${pad(hours)}:${pad(minutes)}`
function weekdayFrom(today: string, day: number, fromToday: boolean): string {
  const ahead = (day - weekday(today) + 7) % 7
  return addDays(today, ahead === 0 && !fromToday ? 7 : ahead)
}
function comingDate(today: string, month: number, day: number, year?: number): string | null {
  const thisYear = Number(today.slice(0, 4))
  const iso = isoOf(year ?? thisYear, month, day)
  if (!civil(iso)) {
    if (year !== undefined || month !== 2 || day !== 29) return null
    for (let next = thisYear + 1; next < thisYear + 8; next++) {
      if (civil(isoOf(next, 2, 29))) return isoOf(next, 2, 29)
    }
    return null
  }
  if (year === undefined && iso < today) return comingDate(today, month, day, thisYear + 1)
  return iso
}
const yearOf = (text: string): number | undefined => {
  if (!/^\d{2}(?:\d{2})?$/.test(text)) return undefined
  const year = Number(text)
  return year < 100 ? 2000 + year : year
}
const fullYear = (word: Word | undefined): number | undefined =>
  /^\d{4}$/.test(word?.key ?? '') ? Number(word?.key) : undefined
function countOf(word: Word | undefined, g: Grammar): number | null {
  const key = bare(word)
  if (/^\d{1,3}$/.test(key)) return Number(key)
  return g.numbers[key] ?? null
}
function dayOfMonth(word: Word | undefined, g: Grammar): number | null {
  const key = word?.key ?? ''
  const written = g.ordinal.exec(key)?.[1] ?? (/^\d{1,2}$/.test(key) ? key : null)
  const day = written === null ? NaN : Number(written)
  return day >= 1 && day <= 31 ? day : null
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
  if (g.today.includes(key)) return { end: at + 1, day: today }
  if (g.tomorrow.includes(key)) return { end: at + 1, day: addDays(today, 1) }
  if (g.yesterday.includes(key)) return { end: at + 1, day: addDays(today, -1) }
  const dayAfter = longestAt(words, at, g.dayAfter)
  if (dayAfter) return { end: at + dayAfter, day: addDays(today, 2) }
  const monthEnd = longestAt(words, at, g.endOfMonth)
  if (monthEnd) return { end: at + monthEnd, day: addDays(addMonths(today.slice(0, 8) + '01', 1), -1) }
  const weekend = longestAt(words, at, g.weekend)
  if (weekend) {
    const now = weekday(today)
    return { end: at + weekend, day: now === 6 || now === 0 ? today : weekdayFrom(today, 6, true) }
  }
  const next = bare(words[at + 1])
  if (g.next.has(key) || g.coming.has(key)) {
    const day = g.weekdays[next]
    if (day !== undefined) return { end: at + 2, day: weekdayFrom(today, day, g.coming.has(key)) }
    if (!g.next.has(key)) return null
    if (g.week.has(next)) return { end: at + 2, day: weekdayFrom(today, 1, false) }
    if (g.weekends.has(next)) {
      const coming = weekdayFrom(today, 6, true)
      return { end: at + 2, day: weekday(today) === 0 ? coming : addDays(coming, 7) }
    }
    if (g.month.has(next)) return { end: at + 2, day: addMonths(`${today.slice(0, 8)}01`, 1) }
    if (g.year.has(next)) return { end: at + 2, day: `${Number(today.slice(0, 4)) + 1}-01-01` }
    return null
  }
  const day = g.weekdays[key]
  if (day !== undefined && (free || !g.shortDays.has(key) || g.context.has(bare(words[at - 1])))) {
    if (g.next.has(next) && g.week.has(bare(words[at + 2]))) {
      return { end: at + 3, day: addDays(weekdayFrom(today, 1, false), (day + 6) % 7) }
    }
    return { end: at + 1, day: weekdayFrom(today, day, true) }
  }
  if (g.within.has(key)) {
    const count = countOf(words[at + 1], g)
    const unit = g.units[bare(words[at + 2])]
    return count !== null && unit ? { end: at + 3, day: AFTER[unit](today, count) } : null
  }
  return writtenDate(words, at, g, today)
}
function writtenDate(words: readonly Word[], at: number, g: Grammar, today: string): SaidDay | null {
  const key = words[at]?.key ?? ''
  if (civil(key)) return { end: at + 1, day: key }
  const slashed = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(key)
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})?$/.exec(key)
  const numeric = slashed ?? dotted
  if (numeric) {
    const first = Number(numeric[1])
    const second = Number(numeric[2])
    const [day, month] = slashed && g.monthFirst ? [second, first] : [first, second]
    const date = comingDate(today, month, day, yearOf(numeric[3] ?? ''))
    return date ? { end: at + 1, day: date } : null
  }
  const named = g.months[bare(words[at])]
  const of = named === undefined && bare(words[at + 1]) === 'of' ? 1 : 0
  const month = named ?? g.months[bare(words[at + 1 + of])]
  const day = dayOfMonth(words[named === undefined ? at : at + 1], g)
  if (day === null || month === undefined) return null
  const end = at + 2 + of
  const year = fullYear(words[end])
  const date = comingDate(today, month, day, year)
  return date ? { end: year ? end + 1 : end, day: date } : null
}
function timeAt(words: readonly Word[], at: number, g: Grammar, asked: boolean): SaidTime | null {
  const word = words[at]
  const key = word?.key ?? ''
  if (key === '') return null
  const named = g.times[bare(word)]
  if (named) return { end: at + 1, time: named }
  const glued = /^(\d{1,2})(?:[:.](\d{2}))?(a\.?m\.?|p\.?m\.?)$/.exec(key)
  const clock = /^(\d{1,2})(?:[:.](\d{2}))?$/.exec(key)
  const next = bare(words[at + 1])
  const half = glued?.[3]?.replace(/\./g, '')
  const meridiem = half ? g.meridiem[half] : (g.meridiem[next] ?? g.meridiem[`${next}.`])
  const hoursText = glued?.[1] ?? clock?.[1]
  if (hoursText === undefined) return null
  if (glued && Object.keys(g.meridiem).length === 0) return null
  const hours = Number(hoursText)
  const minutes = Number(glued?.[2] ?? clock?.[2] ?? '0')
  if (minutes > 59) return null
  const end = at + 1 + (!glued && meridiem ? 1 : 0)
  if (meridiem) {
    if (hours < 1 || hours > 12) return null
    const base = hours % 12
    return { end, time: timeOf(meridiem === 'pm' ? base + 12 : base, minutes) }
  }
  const oclock = g.oclock.has(next)
  const colon = key.includes(':')
  if (hours > 23) return null
  if (!colon && !oclock && !asked) return null
  const afternoon = !colon && !oclock && !key.includes('.') && hours >= 1 && hours <= 7 && !hoursText.startsWith('0')
  const time = timeOf(afternoon ? hours + 12 : hours, minutes)
  return afternoon ? { end, time, guessed: true } : { end: oclock ? end + 1 : end, time }
}
export function timeInPart(words: readonly Word[], at: number, g: Grammar, part: string): SaidTime | null {
  const said = askedTime(words, at, g)
  if (!said) return null
  const hours = Number(said.time.slice(0, 2))
  const minutes = Number(said.time.slice(3))
  const evening = Number(part.slice(0, 2)) >= 12
  if (evening && hours < 12) return { end: said.end, time: timeOf(hours + 12, minutes) }
  if (!evening && said.guessed) return { end: said.end, time: timeOf(hours - 12, minutes) }
  return said
}
export function askedTime(words: readonly Word[], at: number, g: Grammar): SaidTime | null {
  if (g.timeWords.has(bare(words[at]))) return timeAt(words, at + 1, g, true)
  const part = g.dayWords.has(bare(words[at])) ? g.partsOfDay[bare(words[at + 1])] : undefined
  if (part) return { end: at + 2, time: part }
  return timeAt(words, at, g, false)
}
function askedDay(words: readonly Word[], at: number, g: Grammar, clock: Clock): SaidDay | null {
  if (g.dayWords.has(bare(words[at]))) {
    if (g.partsOfDay[bare(words[at + 1])]) return null
    const day = dayAt(words, at + 1, g, clock, true) ?? monthDayAt(words, at + 1, g, clock.today)
    if (day) return day
  }
  return dayAt(words, at, g, clock)
}
function monthDayAt(words: readonly Word[], at: number, g: Grammar, today: string): SaidDay | null {
  const from = g.articles.has(bare(words[at])) ? at + 1 : at
  const written = g.ordinal.exec(words[from]?.key ?? '')?.[1]
  const day = Number(written)
  if (written === undefined || day < 1 || day > 31) return null
  for (let ahead = 0; ahead < 12; ahead++) {
    const month = addMonths(`${today.slice(0, 8)}01`, ahead)
    const iso = isoOf(Number(month.slice(0, 4)), Number(month.slice(5, 7)), day)
    if (civil(iso) && iso >= today) return { end: from + 1, day: iso }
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
