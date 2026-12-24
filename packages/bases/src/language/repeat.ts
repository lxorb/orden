import { monthName, ordinal, weekdayName } from '../dates'
import { dayOf, everyDay, parseRule, type Rule } from '../recurrence'
import type { Grammar } from './grammar'
import { askedTime, type Clock, dayAt, timeInPart } from './when'
import { bare, longestAt, type Word } from './words'

export interface Repeat {
  end: number
  rule: Rule
  first?: string
  time?: string
}
const MOST_WORDS = 9
const ORDINAL = /^\d{1,2}(?:st|nd|rd|th)$/
const UNIT = /^(day|week|month|year)$/
function inEnglish(word: Word, g: Grammar): string {
  const key = bare(word)
  const nth = g.ordinal.exec(word.key)?.[1]
  const [day, month] = [g.weekdays.get(key), g.months.get(key)]
  if (nth !== undefined) return ordinal(Number(nth))
  if (day !== undefined) return weekdayName(day).toLowerCase()
  if (month !== undefined) return monthName(month).toLowerCase()
  if (g.last.has(key)) return 'last'
  if (g.workdays.has(key)) return 'weekday'
  if (g.weekends.has(key)) return 'weekend'
  return key === 'und' ? 'and' : (g.numbers.get(key)?.toString() ?? g.units.get(key) ?? key)
}
function ruleWords(words: readonly string[]): string {
  const [every = '', second = '', third = ''] = words
  const day = dayOf(third) !== undefined
  if (second === 'other' && day) return `${every} 2 weeks on ${words.slice(2).join(' ')}`
  const nth = ORDINAL.test(second)
  if (words.length === 2 && nth) return `${every} month on the ${second}`
  if (words.length === 3 && (nth || second === 'last')) {
    if (day) return `${every} month on the ${second} ${third}`
    if (nth && UNIT.test(third)) return `${every} ${Number.parseInt(second, 10)} ${third}s`
    if (third === 'day') return `${every} month on the last`
  }
  return words.join(' ')
}
function ruleAt(words: readonly Word[], at: number, g: Grammar): Repeat | null {
  const key = bare(words[at])
  const whole = parseRule(g.rules.get(key) ?? '')
  if (whole) return { end: at + 1, rule: whole }
  const done = g.everyDone.has(key)
  if (!done && !g.every.has(key)) return null
  const all = words.slice(at, at + MOST_WORDS).map((word) => (g.lang === 'de' ? inEnglish(word, g) : bare(word)))
  all[0] = done ? 'every!' : 'every'
  const nth = g.ordinals.get(bare(words[at + 1]))
  if (nth !== undefined) all[1] = ordinal(nth)
  if (g.other.has(bare(words[at + 1]))) all[1] = 'other'
  for (let count = all.length; count > 1; count--) {
    const said = all.slice(0, count)
    if (said.at(-1) === 'and') continue
    if (count === 2 && ORDINAL.test(said[1] ?? '') && g.months.has(bare(words[at + 2]))) return null
    const rule = parseRule(ruleWords(said))
    if (rule) return { end: at + count, rule }
  }
  return null
}
export function repeatAt(words: readonly Word[], at: number, g: Grammar, clock: Clock): Repeat | null {
  const part = g.every.has(bare(words[at])) ? g.partsOfDay.get(bare(words[at + 1])) : undefined
  if (part) return { end: at + 2, rule: everyDay(), time: part, ...timeInPart(words, at + 2, g, part) }
  const read = ruleAt(words, at, g)
  if (!read) return null
  const { rule } = read
  let end = read.end + (rule.unit === 'month' ? longestAt(words, read.end, g.ofTheMonth) : 0)
  let first: string | undefined
  let time = g.partsOfDay.get(bare(words[end]))
  if (time) ({ end, time } = timeInPart(words, end + 1, g, time) ?? { end: end + 1, time })
  const boundAt = (from: number) => {
    const key = bare(words[from])
    const isStart = g.starting.has(key)
    if (!isStart && !g.until.has(key)) return null
    const day = dayAt(words, from + 1, g, clock, true)
    return day && { isStart, ...day }
  }
  for (let turn = 0; turn < 2; turn++) {
    let bound = boundAt(end)
    if (!bound && time === undefined) {
      const said = askedTime(words, end, g)
      bound = said && boundAt(said.end)
      if (bound) time = said?.time
    }
    if (!bound) break
    if (bound.isStart) first = bound.day
    else rule.until = bound.day
    end = bound.end
  }
  return { end, rule, ...(first && { first }), ...(time && { time }) }
}
