import { addDays, addMonths, civil, dayNumber, daysInMonth, fromDayNumber, isoOf, weekday } from '@orden/markdown/days'
import { monthName, ordinal as suffixed, weekdayName } from './dates'
import { DAYS_EN, MONTHS_EN, numbered } from './day-names'
import { countedRule, writtenRule } from './when-done'

interface OnDay {
  day: number
  nth?: number
}
export interface Rule {
  every: number
  unit: 'day' | 'week' | 'month' | 'year'
  weekdays: OnDay[]
  monthDays: number[]
  months: number[]
  whenDone: boolean
  until?: string
  count?: number
}
export const everyDay = (): Rule => ({
  every: 1,
  unit: 'day',
  weekdays: [],
  monthDays: [],
  months: [],
  whenDone: false,
})
const onDays = (days: readonly number[]): Pick<Rule, 'unit' | 'weekdays'> => ({
  unit: 'week',
  weekdays: days.map((day) => ({ day })),
})
const WORKDAYS = [1, 2, 3, 4, 5]
const WEEKEND = [6, 0]
const AMOUNTS = numbered(1, ['one', 'two other', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'])
const amountOf = (word: string) => AMOUNTS.get(word) ?? (/^\d+$/.test(word) ? Number(word) : undefined)
export const dayOf = (word: string) => DAYS_EN.get(word) ?? DAYS_EN.get(word.replace(/s$/, ''))
const monthOf = (word: string) => MONTHS_EN.get(word)
const ORDINALS = numbered(1, ['first', 'second', 'third', 'fourth', 'fifth'])
function ordinalOf(word: string): number | undefined {
  const digits = /^(\d+)(?:st|nd|rd|th)?$/.exec(word)?.[1]
  return digits ? Number(digits) : ORDINALS.get(word)
}
function monthDay(one = '', two = ''): Pick<Rule, 'unit' | 'months' | 'monthDays'> | null {
  const [month, day] = monthOf(one) === undefined ? [monthOf(two), ordinalOf(one)] : [monthOf(one), ordinalOf(two)]
  return month === undefined || day === undefined ? null : { unit: 'year', months: [month], monthDays: [day] }
}
function yearlyDate(words: readonly string[]): ReturnType<typeof monthDay> {
  const [one = '', two = '', three] = words
  const date =
    words.length === 2
      ? monthDay(one, two)
      : words.length === 3 && two === 'of' && monthOf(one) === undefined
        ? monthDay(one, three)
        : null
  const { months: [month = 0] = [], monthDays: [day = 0] = [] } = date ?? {}
  return day >= 1 && day <= daysInMonth(2024, month) ? date : null
}
function readUntil(words: string): string | null {
  const text = words.trim().replace(/,/g, ' ').replace(/\s+/g, ' ')
  if (civil(text)) return text
  let [year, month, day] = [0, 0, 0]
  for (const part of text.split(' ')) {
    month = monthOf(part) ?? month
    if (/^\d{4}$/.test(part)) year = Number(part)
    else day = ordinalOf(part) ?? day
  }
  const iso = isoOf(year, month, day)
  return year && civil(iso) ? iso : null
}
function readUnit(word: string): Partial<Rule> | undefined {
  const unit = word.replace(/s$/, '')
  if (unit === 'weekday' || unit === 'workday') return onDays(WORKDAYS)
  if (unit === 'weekend') return onDays(WEEKEND)
  return unit === 'day' || unit === 'week' || unit === 'month' || unit === 'year' ? { unit } : undefined
}
export function parseRule(written: string): Rule | null {
  const { rule: said, whenDone } = countedRule(written.replace(/\s+/g, ' '))
  const rule: Rule = { ...everyDay(), whenDone }
  let text = said.toLowerCase()
  const cutOff = (pattern: RegExp) => {
    const found = pattern.exec(text)
    if (found) text = text.slice(0, found.index)
    return found?.[1]
  }
  const count = cutOff(/ for (\d+) times?$/)
  if (count) rule.count = Number(count)
  const until = cutOff(/ until (.+)$/)
  if (until !== undefined) {
    const date = readUntil(until)
    if (!date) return null
    rule.until = date
  }
  const words = text.replace(/,/g, ' , ').split(' ').filter(Boolean)
  if (words.shift() !== 'every') return null
  const date = yearlyDate(words)
  if (date) return { ...rule, ...date }

  let at = 0
  const peek = (ahead = 0) => words[at + ahead] ?? ''
  const take = <T>(read: (word: string) => T | undefined): T | undefined => {
    const value = read(peek())
    if (value !== undefined) at++
    return value
  }
  const passed = (...any: readonly string[]) => take((word) => any.includes(word) || undefined)
  const many = <T>(read: (word: string) => T | undefined): T[] => {
    const out: T[] = []
    for (let one = take(read); one !== undefined; one = take(read)) {
      out.push(one)
      passed(',', 'and')
    }
    return out
  }
  const days = () => onDays(many(dayOf))
  rule.every = take(amountOf) ?? 1
  if (rule.every < 1) return null
  const unit = take(readUnit)
  if (unit) Object.assign(rule, unit)
  else if (dayOf(peek()) !== undefined) Object.assign(rule, days())
  else if (monthOf(peek()) !== undefined) Object.assign(rule, { unit: 'year', months: many(monthOf) })
  else return null
  if (rule.unit === 'year' && peek() === 'in' && monthOf(peek(1)) !== undefined) {
    at++
    rule.months = many(monthOf)
  }
  if (passed('on')) {
    if (passed('the')) {
      do {
        let nth = take(ordinalOf)
        if (passed('last')) nth = -(nth ?? 1)
        if (nth === undefined) return null
        const day = take(dayOf)
        if (day === undefined) rule.monthDays.push(nth)
        else rule.weekdays.push({ day, nth })
        if (!passed(',', 'and')) break
        passed('the')
      } while (peek())
    } else if (dayOf(peek()) !== undefined) {
      rule.weekdays = days().weekdays
    } else {
      const date = monthDay(peek(), peek(1))
      if (!date) return null
      at += 2
      rule.months = date.months
      rule.monthDays = date.monthDays
    }
  }
  return at < words.length ? null : rule
}
const timesText = (count: number) => `${count} time${count === 1 ? '' : 's'}`
export const fewerTimes = (written: string, count: number): string =>
  written.replace(/ for \d+ times?(?= when done$|$)/i, ` for ${timesText(count)}`)
function nthText(nth: number): string {
  if (nth === -1) return 'last'
  return nth < 0 ? `${suffixed(-nth)} last` : suffixed(nth)
}
const mondayFirst = (day: number) => (day + 6) % 7
const joined = (parts: readonly string[]): string =>
  parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}`
function untilText(iso: string): string {
  const parts = civil(iso)
  return parts ? `${monthName(parts.month)} ${parts.day}, ${parts.year}` : iso
}
function periodText({ every, unit, weekdays, monthDays, months }: Rule): string {
  const each = every === 1 ? `every ${unit}` : `every ${every} ${unit}s`
  if (unit === 'week') {
    const days = weekdays.map((one) => mondayFirst(one.day)).sort((a, b) => a - b)
    const plain = weekdays.every((one) => one.nth === undefined)
    if (every === 1 && plain && days.length === 5 && days.every((day) => day < 5)) return 'every weekday'
    return each + (days.length ? ` on ${days.map((day) => weekdayName((day + 1) % 7)).join(', ')}` : '')
  }
  const named = weekdays.map(({ day, nth }) => `${nth === undefined ? '' : `${nthText(nth)} `}${weekdayName(day)}`)
  const days = [...monthDays.map(nthText), ...named]
  const inMonths = joined(months.map(monthName))
  const period = unit !== 'year' || !inMonths ? each : every === 1 ? `every ${inMonths}` : `${each} in ${inMonths}`
  return days.length ? `${period} on the ${joined(days)}` : period
}
export function ruleText(rule: Rule): string {
  const until = rule.until ? ` until ${untilText(rule.until)}` : ''
  const count = rule.count === undefined ? '' : ` for ${timesText(rule.count)}`
  return writtenRule({ rule: periodText(rule) + until + count, whenDone: rule.whenDone })
}
function daysIn(rule: Rule, first: string, fallback: number, clamp: boolean): string[] {
  const { year = 0, month = 1 } = civil(first) ?? {}
  const length = daysInMonth(year, month)
  const days = new Set(
    rule.monthDays.map((day) => Math.min(day < 0 ? length + day + 1 : day, length)).filter((day) => day >= 1),
  )
  for (const { day, nth } of rule.weekdays) {
    const all: number[] = []
    for (let one = 1 + ((day - weekday(first) + 7) % 7); one <= length; one += 7) all.push(one)
    const picked = nth === undefined ? all : [all[nth > 0 ? nth - 1 : all.length + nth]]
    for (const one of picked) if (one !== undefined) days.add(one)
  }
  if (!rule.monthDays.length && !rule.weekdays.length && (clamp || fallback <= length))
    days.add(Math.min(fallback, length))
  return [...days].sort((a, b) => a - b).map((day) => isoOf(year, month, day))
}
function candidates(rule: Rule, start: string, period: number): string[] {
  const parts = civil(start)
  if (!parts) return []
  const { weekdays, months } = rule
  const step = period * rule.every
  switch (rule.unit) {
    case 'day': {
      const date = addDays(start, step)
      return !weekdays.length || weekdays.some((one) => one.day === weekday(date)) ? [date] : []
    }
    case 'week': {
      const monday = dayNumber(start) - mondayFirst(weekday(start)) + step * 7
      const days = weekdays.length ? weekdays.map((one) => one.day) : [weekday(start)]
      return [...new Set(days.map(mondayFirst))].sort((a, b) => a - b).map((offset) => fromDayNumber(monday + offset))
    }
    case 'month':
      return daysIn(rule, addMonths(`${start.slice(0, 8)}01`, step), parts.day, true)
    case 'year': {
      const own = months.length ? [...months].sort((a, b) => a - b) : [parts.month]
      return own.flatMap((month) => daysIn(rule, isoOf(parts.year + step, month, 1), parts.day, !months.length))
    }
  }
}
export const PERIOD_DAYS = { day: 1, week: 7, month: 31, year: 366 }
const MOST_PERIODS = 2000
export function nextDate(rule: Rule, start: string, after: string): string | null {
  const passed = Math.floor((dayNumber(after) - dayNumber(start)) / (PERIOD_DAYS[rule.unit] * rule.every)) - 1
  const first = after < start ? 0 : Math.max(0, passed)
  for (let period = first; period < first + MOST_PERIODS; period++) {
    for (const date of candidates(rule, start, period)) {
      if (date < start || date <= after) continue
      return rule.until && date > rule.until ? null : date
    }
  }
  return null
}
