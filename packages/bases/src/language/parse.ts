import { TAG_NAME } from '@orden/markdown/tags'
import { tagsIn } from '@orden/markdown/task-line'
import { addDays } from '../dates'
import { nextDate, ruleText } from '../recurrence'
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
const GRAMMARS: Record<string, Grammar> = { en: EN, 'en-us': EN_US, de: DE }
function grammarsFor(langs: readonly string[]): Grammar[] {
  const out: Grammar[] = []
  for (const lang of [...langs, 'en']) {
    const lower = lang.toLowerCase()
    const found = GRAMMARS[lower] ?? GRAMMARS[lower.split('-')[0] ?? '']
    if (found && !out.some((one) => one.lang.startsWith(found.lang.slice(0, 2)))) out.push(found)
  }
  return out
}
interface Found {
  kind: Chip['kind']
  says: Chip['says']
  at: number
  end: number
  slots: readonly string[]
  passed?: boolean
  apply(into: TypedTodo): void
}
const TAG = new RegExp(String.raw`^[#@%](${TAG_NAME})$`, 'u')
const isLabel = (name: string): boolean => name.length <= TODO_LIMITS.label
const PRIORITY = /^p([1-4])$/i
function deadline(at: number, end: number, day: string, time: string | undefined): Found {
  return {
    kind: 'deadline',
    says: time ? ['deadline', 'deadlineTime'] : ['deadline'],
    at,
    end,
    slots: ['deadline'],
    apply(into) {
      into.deadline = day
      if (time) into.deadlineTime = time
    },
  }
}
function bracedAt(words: readonly Word[], at: number, g: Grammar, clock: Clock): Found | null {
  const first = words[at]
  if (!first?.raw.startsWith('{')) return null
  let close = at
  while (close < words.length && !(words[close]?.raw.endsWith('}') ?? false)) close++
  if (close >= words.length || close - at > 5) return null
  const inner = words.slice(at, close + 1).map((word, index, all) => {
    let raw = word.raw
    if (index === 0) raw = raw.slice(1)
    if (index === all.length - 1) raw = raw.slice(0, -1)
    return { ...word, raw, key: raw.toLowerCase().replace(/[,;]+$/u, '') }
  })
  const day = dayAt(inner, 0, g, clock, true)
  const time = day && askedTime(inner, day.end, g)
  if (!day || (time ?? day).end !== inner.length) return null
  return deadline(at, close + 1, day.day, time?.time)
}
function markAt(words: readonly Word[], at: number): Found | null {
  const { raw = '', key = '' } = words[at] ?? {}
  const name = TAG.exec(raw.replace(/[,;.]+$/u, ''))?.[1]
  if (name && isLabel(name)) {
    return {
      kind: 'tag',
      says: [],
      at,
      end: at + 1,
      slots: [`tag ${at}`],
      apply(into) {
        if (!into.labels.includes(name)) into.labels.push(name)
      },
    }
  }
  const level = key === '!!!' ? '1' : PRIORITY.exec(key)?.[1]
  if (!level) return null
  const priority = (4 - Number(level)) as 0 | 1 | 2 | 3
  return {
    kind: 'priority',
    says: ['priority'],
    at,
    end: at + 1,
    slots: ['priority'],
    apply: (into) => (into.priority = priority),
  }
}
function repeatsAt(words: readonly Word[], at: number, g: Grammar, clock: Clock): Found | null {
  const repeat = repeatAt(words, at, g, clock)
  if (!repeat) return null
  const { rule, first } = repeat
  const said = repeat.time ? null : askedTime(words, repeat.end, g)
  const time = repeat.time ?? said?.time
  return {
    kind: 'repeat',
    says: ['repeat', ...(first ? (['start'] as const) : []), ...(time ? (['startTime'] as const) : [])],
    at,
    end: said?.end ?? repeat.end,
    slots: ['repeat'],
    apply(into) {
      into.repeat = ruleText(rule)
      if (time) into.startTime ??= time
      if (into.start !== undefined && !first) return
      const from = first ?? clock.today
      const since = from < clock.today ? clock.today : from
      const start = nextDate(rule, from, addDays(since, -1)) ?? since
      const gone = !first && start === clock.today && into.startTime !== undefined && !ahead(into.startTime, clock)
      into.start = gone ? (nextDate(rule, addDays(start, 1), start) ?? start) : start
    },
  }
}
function foundAt(words: readonly Word[], at: number, g: Grammar, clock: Clock): Found | null {
  const marked = markAt(words, at) ?? bracedAt(words, at, g, clock) ?? repeatsAt(words, at, g, clock)
  if (marked) return marked
  const when = clockedDay(words, at, g, clock)
  if (!when) return null
  const { day, time, end } = when
  if (g.deadlineWords.has(bare(words[at]))) return deadline(at, end, day, time)
  return {
    kind: 'when',
    says: time ? ['start', 'startTime'] : ['start'],
    at,
    end,
    passed: day < clock.today,
    slots: ['day', ...(time ? ['time'] : [])],
    apply(into) {
      into.start = day
      if (time) into.startTime = time
    },
  }
}
const ahead = (time: string, clock: Clock): boolean =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) > clock.minutes
function standing(found: readonly Found[]): Found[] {
  const last = new Map<string, Found>()
  for (const one of found) for (const slot of one.slots) last.set(slot, one)
  return found.filter((one) => one.slots.some((slot) => last.get(slot) === one))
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
  const spanOf = ({ at, end }: { at: number; end: number }): Span => ({
    from: words[at]?.from ?? 0,
    to: words[end - 1]?.to ?? 0,
  })
  const found: Found[] = []
  for (let at = 0; at < words.length;) {
    let best: Found | null = null
    for (const g of grammars) {
      const one = foundAt(words, at, g, clock)
      if (one && (!best || one.end > best.end)) best = one
    }
    const span = best && spanOf(best)
    if (best && span && !kept.some((one) => one.from < span.to && one.to > span.from)) {
      if (!best.passed) found.push(best)
      at = best.end
    } else {
      at++
    }
  }
  const chosen = standing(found)
  const chips = chosen.map((one) => ({ kind: one.kind, says: one.says, ...spanOf(one) }))
  const out: TypedTodo = { title: wordsLeft(text, chips), labels: [], chips }
  for (const one of chosen) if (one.kind !== 'repeat') one.apply(out)
  for (const one of chosen) if (one.kind === 'repeat') one.apply(out)
  const notTags = new Set(escaped.map(({ from }) => ESCAPED_TAG.exec(text.slice(from))?.[1]))
  for (const tag of tagsIn(out.title)) {
    if (isLabel(tag) && !notTags.has(tag) && !out.labels.includes(tag)) out.labels.push(tag)
  }
  return out
}
const ESCAPED_TAG = new RegExp(String.raw`^#(${TAG_NAME})`, 'u')
function wordsLeft(text: string, chips: readonly Chip[]): string {
  let left = ''
  let at = 0
  for (const chip of chips) {
    left += `${text.slice(at, chip.from)} `
    at = chip.to
  }
  return `${left}${text.slice(at)}`.replace(/\s+/gu, ' ').trim()
}
