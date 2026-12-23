import type { Arrived } from '@orden/contracts'
import { isRecord, isString, parsed } from '../../platform/src/api'
import { type LaidOut, occurrenceField, REMIND_AT, sortedTodos, type Todo } from '../../tasks-model/src/api'
import type { TodoScreen, TodoView } from './nav.svelte'
import { inView } from './views'

export const REMIND_BEFORE: readonly number[] = [-1, 0, 5, 15, 30, 60]
const MOST = 5
const LINK = /^orden-todo:\/\/([a-z]+)\/?$/
export interface PhoneHost {
  add(words: string): void
  open(id: string): void
  tick(id: string, seen?: string | null): void
  go(to: TodoScreen | TodoView): void
}
export function placeOf(link: string): TodoScreen | TodoView | 'add' | null {
  const found = LINK.exec(link.trim())?.[1]
  return found === 'today' || found === 'upcoming' || found === 'all' || found === 'board' || found === 'add'
    ? found
    : null
}
export function sharedWords({ subject, items }: Arrived): string {
  return [subject, ...items.map((one) => one.text ?? '')]
    .map((one) => one.replace(/\s+/g, ' ').trim())
    .filter((one, at, all) => one && all.indexOf(one) === at)
    .join(' ')
}
export function remindWords(before: number): string {
  if (before < 0) return 'Off'
  const at = new Date(2000, 0, 1, REMIND_AT, -before)
  return `At ${String(at.getHours())}:${String(at.getMinutes()).padStart(2, '0')}`
}
export function planOf({ coming, due, late, asked }: LaidOut): string {
  return JSON.stringify({
    reminders: coming,
    late,
    asked: [...asked, ...due.map((one) => `${one.path} ${one.hash}`)],
    words: { done: 'Done', snooze: 'Snooze', channel: 'Reminders' },
  })
}
export function pressesOf(json: string): { act: string; id: string; hash: string }[] {
  const held = parsed(json)
  const words = (value: unknown) => (isString(value) ? value : '')
  return (Array.isArray(held) ? held.filter(isRecord) : [])
    .map(({ act, path, hash }) => ({ act: words(act), id: words(path), hash: words(hash) }))
    .filter((one) => one.id)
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
