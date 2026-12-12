import { occurrenceField, REMIND_AT, remindersOf, sortedTodos, type Todo } from '../../tasks-model/src/api'
import type { TodoScreen, TodoView } from './nav.svelte'
import { inView } from './views'

export const REMIND_BEFORE: readonly number[] = [-1, 0, 5, 15, 30, 60]
const MOST = 5
const LATE = 7 * 86_400_000
const LINK = /^orden-todo:\/\/([a-z]+)\/?$/
interface Asked {
  command: string
  open: string
  tick: string
  tickOccurrence?: string
  link: string
}
export interface PhoneHost {
  add(words: string): void
  open(id: string): void
  tick(id: string, seen?: string | null): void
  go(to: TodoScreen | TodoView): void
}
const words = (value: unknown): string => (typeof value === 'string' ? value : '')
function read(json: string): unknown {
  try {
    return JSON.parse(json)
  } catch {
    return null
  }
}
export function askedOf(json: string): Asked {
  const held = read(json)
  const one = typeof held === 'object' && held !== null ? (held as Record<string, unknown>) : {}
  return {
    command: words(one.command),
    open: words(one.open),
    tick: words(one.tick),
    ...(typeof one.tickOccurrence === 'string' ? { tickOccurrence: one.tickOccurrence } : {}),
    link: words(one.link),
  }
}
export function placeOf(link: string): TodoScreen | TodoView | 'add' | null {
  const found = LINK.exec(link.trim())?.[1]
  return found === 'today' || found === 'upcoming' || found === 'all' || found === 'board' || found === 'add'
    ? found
    : null
}
export function sharedWords(json: string): string {
  const held = read(json)
  if (typeof held !== 'object' || held === null) return ''
  const { subject, items } = held as { subject?: unknown; items?: unknown }
  const texts = Array.isArray(items)
    ? items.map((one: unknown) =>
        words(typeof one === 'object' && one !== null ? (one as { text?: unknown }).text : ''),
      )
    : []
  return [words(subject), ...texts]
    .map((one) => one.replace(/\s+/g, ' ').trim())
    .filter((one, at, all) => one && all.indexOf(one) === at)
    .join(' ')
}
export function remindWords(before: number): string {
  if (before < 0) return 'Off'
  const at = new Date(2000, 0, 1, REMIND_AT, -before)
  return `At ${String(at.getHours())}:${String(at.getMinutes()).padStart(2, '0')}`
}
function dueOf(todos: readonly Todo[], now: number, before: number): string[] {
  return remindersOf(todos, now - LATE, before, Infinity)
    .filter((one) => one.at <= now)
    .map((one) => one.id)
}
export function planOf(todos: readonly Todo[], now: number, before: number): string {
  return JSON.stringify({
    reminders: remindersOf(todos, now, before),
    due: dueOf(todos, now, before),
    words: { done: 'Done', snooze: 'Snooze', channel: 'Reminders' },
  })
}
export function pressesOf(json: string): { act: string; id: string; hash: string }[] {
  const held = read(json)
  if (!Array.isArray(held)) return []
  return held.flatMap((one: unknown) => {
    if (typeof one !== 'object' || one === null) return []
    const { act, path, hash } = one as { act?: unknown; path?: unknown; hash?: unknown }
    return words(path) ? [{ act: words(act), id: words(path), hash: words(hash) }] : []
  })
}
export function widgetOf(todos: readonly Todo[], today: string): string {
  const due = sortedTodos(
    todos.filter((one) => !one.done && inView(one, 'today', today)),
    'deadline',
  )
  return JSON.stringify({
    title: 'Orden Todo',
    empty: '',
    notes: [],
    today: {
      title: 'Today',
      empty: 'Nothing left for today',
      tasks: due
        .slice(0, MOST)
        .map((one) => ({ text: one.title, at: one.id, space: '', path: one.id, ...occurrenceField(one) })),
    },
  })
}
