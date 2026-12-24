import { TAG_NAME } from '@orden/markdown/tags'
import { tagsIn } from '@orden/markdown/task-line'
import { addDays } from '@orden/markdown/days'
import { nextDate, type Rule, ruleText } from '../recurrence'
import { TODO_LIMITS } from '../todo-changes'
import { DE } from './de'
import { EN, EN_US } from './en'
import type { Grammar } from './grammar'
import { repeatAt } from './repeat'
import { askedTime, type Clock, clockedDay, clockOf, dayAt } from './when'
import { bare, type Word, wordsOf } from './words'

interface Span {
  from: number
  to: number
}
interface Said {
  start?: string
  startTime?: string
  deadline?: string
  deadlineTime?: string
  priority?: 0 | 1 | 2 | 3
  repeat?: string
}
interface Chip extends Span {
  kind: 'when' | 'repeat' | 'priority' | 'tag' | 'deadline'
  says: readonly (keyof Said)[]
}
export interface TypedTodo extends Said {
  title: string
  labels: string[]
  chips: Chip[]
}
const GRAMMARS = new Map([
  ['en', EN],
  ['en-us', EN_US],
  ['de', DE],
])
function grammarsFor(langs: readonly string[]): Grammar[] {
  const out = new Map<string, Grammar>()
  for (const lang of [...langs, 'en']) {
    const spoken = lang.toLowerCase().split('-')[0] ?? ''
    const found = GRAMMARS.get(lang.toLowerCase()) ?? GRAMMARS.get(spoken)
    if (found && !out.has(spoken)) out.set(spoken, found)
  }
  return [...out.values()]
}
interface Found {
  kind: Chip['kind']
  at: number
  end: number
  said: Said
  label?: string
  rule?: Rule
  passed?: boolean
}
const TAG = new RegExp(String.raw`^[#@%](${TAG_NAME})$`, 'u')
const ESCAPED_TAG = new RegExp(String.raw`^#(${TAG_NAME})`, 'u')
const PRIORITY = /^(?:p([1-4])|!!!)$/i
const isLabel = (name: string): boolean => name.length <= TODO_LIMITS.label
const deadlineOf = (day: string, time?: string): Pick<Found, 'kind' | 'said'> => ({
  kind: 'deadline',
  said: { deadline: day, ...(time && { deadlineTime: time }) },
})
function bracedAt(words: readonly Word[], at: number, g: Grammar, clock: Clock): Found | null {
  const last = words.slice(at, at + 6).findIndex(({ raw }) => raw.endsWith('}'))
  if (last === -1 || !words[at]?.raw.startsWith('{')) return null
  const end = at + last + 1
  const braced = words.slice(at, end).map(({ raw }) => raw)
  const inner = wordsOf(braced.join(' ').slice(1, -1))
  const day = dayAt(inner, 0, g, clock, true)
  const time = day && askedTime(inner, day.end, g)
  return day && (time ?? day).end === inner.length ? { at, end, ...deadlineOf(day.day, time?.time) } : null
}
function markAt(words: readonly Word[], at: number): Found | null {
  const { raw = '', key = '' } = words[at] ?? {}
  const label = TAG.exec(raw.replace(/[,;.]+$/u, ''))?.[1]
  if (label && isLabel(label)) return { kind: 'tag', at, end: at + 1, said: {}, label }
  const level = PRIORITY.exec(key)
  return (
    level && { kind: 'priority', at, end: at + 1, said: { priority: (4 - Number(level[1] ?? 1)) as 0 | 1 | 2 | 3 } }
  )
}
function repeatsAt(words: readonly Word[], at: number, g: Grammar, clock: Clock): Found | null {
  const repeat = repeatAt(words, at, g, clock)
  if (!repeat) return null
  const { rule, first } = repeat
  const { end, time } = repeat.time ? repeat : { ...repeat, ...askedTime(words, repeat.end, g) }
  const said: Said = { repeat: ruleText(rule), ...(first && { start: first }), ...(time && { startTime: time }) }
  return { kind: 'repeat', at, end, said, rule }
}
function foundAt(words: readonly Word[], at: number, g: Grammar, clock: Clock): Found | null {
  const marked = markAt(words, at) ?? bracedAt(words, at, g, clock) ?? repeatsAt(words, at, g, clock)
  if (marked) return marked
  const when = clockedDay(words, at, g, clock)
  if (!when) return null
  const { day, time, end } = when
  if (g.deadlineWords.has(bare(words[at]))) return { at, end, ...deadlineOf(day, time) }
  return { kind: 'when', at, end, said: { start: day, ...(time && { startTime: time }) }, passed: day < clock.today }
}
const saysOf = ({ said }: Found) => Object.keys(said) as (keyof Said)[]
const slotsOf = (one: Found): readonly string[] =>
  one.kind === 'when' ? saysOf(one) : [one.kind === 'tag' ? `tag ${one.at}` : one.kind]
function standing(found: readonly Found[]): Found[] {
  const last = new Map(found.flatMap((one) => slotsOf(one).map((slot) => [slot, one])))
  return found.filter((one) => slotsOf(one).some((slot) => last.get(slot) === one))
}
function firstDay(
  rule: Rule,
  first: string | undefined,
  time: string | undefined,
  { today, time: now }: Clock,
): string {
  const from = first ?? today
  const since = from < today ? today : from
  const start = nextDate(rule, from, addDays(since, -1)) ?? since
  const gone = !first && start === today && time !== undefined && time <= now
  return gone ? (nextDate(rule, addDays(start, 1), start) ?? start) : start
}
export function parseTodo(
  text: string,
  langs: readonly string[],
  now: Date,
  { keep = [], escaped = [] }: { keep?: readonly Span[]; escaped?: readonly Span[] } = {},
): TypedTodo {
  const words = wordsOf(text)
  const grammars = grammarsFor(langs)
  const clock = clockOf(now)
  const kept = [...keep, ...escaped]
  const spanOf = ({ at, end }: Found): Span => ({ from: words[at]?.from ?? 0, to: words[end - 1]?.to ?? 0 })
  const isKept = ({ from, to }: Span) => kept.some((one) => one.from < to && one.to > from)
  const found: Found[] = []
  for (let at = 0; at < words.length;) {
    const [best] = grammars.flatMap((g) => foundAt(words, at, g, clock) ?? []).sort((a, b) => b.end - a.end)
    if (best && !isKept(spanOf(best))) {
      if (!best.passed) found.push(best)
      at = best.end
    } else at++
  }
  const chosen = standing(found)
  const chips = chosen.map((one) => ({ kind: one.kind, says: saysOf(one), ...spanOf(one) }))
  const labels = new Set(chosen.flatMap(({ label }) => label ?? []))
  const out: TypedTodo = { title: wordsLeft(text, chips), labels: [], chips }
  for (const { kind, said } of chosen) if (kind !== 'repeat') Object.assign(out, said)
  for (const { rule, said } of chosen) {
    if (!rule) continue
    Object.assign(out, { ...said, ...(out.startTime && { startTime: out.startTime }) })
    if (said.start || !out.start) out.start = firstDay(rule, said.start, out.startTime, clock)
  }
  const notTags = new Set(escaped.map(({ from }) => ESCAPED_TAG.exec(text.slice(from))?.[1]))
  for (const tag of tagsIn(out.title)) if (isLabel(tag) && !notTags.has(tag)) labels.add(tag)
  out.labels = [...labels]
  return out
}
function wordsLeft(text: string, chips: readonly Chip[]): string {
  let left = ''
  let at = 0
  for (const { from, to } of chips) {
    left += `${text.slice(at, from)} `
    at = to
  }
  return `${left}${text.slice(at)}`.replace(/\s+/gu, ' ').trim()
}
