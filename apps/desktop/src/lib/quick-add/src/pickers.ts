import CalendarDays from 'lucide/dist/esm/icons/calendar-days.mjs'
import CalendarRange from 'lucide/dist/esm/icons/calendar-range.mjs'
import CalendarSearch from 'lucide/dist/esm/icons/calendar-search.mjs'
import CalendarX from 'lucide/dist/esm/icons/calendar-x.mjs'
import Clock from 'lucide/dist/esm/icons/clock.mjs'
import Flag from 'lucide/dist/esm/icons/flag.mjs'
import Hash from 'lucide/dist/esm/icons/hash.mjs'
import { addDays, weekday } from '@orden/bases'
import type { Priority } from '@orden/markdown/task-line'
import { DIVIDER, type MenuEntry } from '../../ui-kit/src/api'
import { dayWords } from './labels'

export interface When {
  due?: string | undefined
  time?: string | undefined
}
const weekendOf = (today: string) => addDays(today, (6 - weekday(today) + 7) % 7)
export type Ask = (kind: 'date' | 'time', value: string | undefined) => Promise<string | null>
export function dayRows(
  current: When,
  today: string,
  set: (when: { due: string | null; time?: string | null }) => void,
  ask: Ask,
): MenuEntry[] {
  const day = (due: string) => ({
    label: dayWords(due, today),
    icon: CalendarDays,
    checked: current.due === due,
    run: () => set({ due }),
  })
  const weekend = weekendOf(today)
  return [
    day(today),
    day(addDays(today, 1)),
    ...(weekend > addDays(today, 1) ? [day(weekend)] : []),
    { ...day(addDays(today, (8 - weekday(today)) % 7 || 7)), label: 'Next week', icon: CalendarRange },
    DIVIDER,
    {
      label: 'Pick a date…',
      icon: CalendarSearch,
      asks: true,
      run: () => void ask('date', current.due).then((due) => due && set({ due })),
    },
    {
      label: 'Set a time…',
      icon: Clock,
      asks: true,
      run: () => void ask('time', current.time).then((time) => time && set({ due: current.due ?? today, time })),
    },
    ...(current.due ? [DIVIDER, { label: 'No date', icon: CalendarX, run: () => set({ due: null, time: null }) }] : []),
  ]
}
export const priorityRows = (current: Priority, set: (priority: Priority) => void): MenuEntry[] =>
  ([1, 2, 3, 4] as const).map((level) => ({
    label: `Priority ${level}`,
    icon: Flag,
    checked: current === level,
    run: () => set(level),
  }))
export function tagRows(
  current: readonly string[],
  known: readonly string[],
  set: (tags: string[]) => void,
): MenuEntry[] {
  const all = [...new Set([...current, ...known])].sort((a, b) => a.localeCompare(b))
  return all.map((tag) => ({
    label: `#${tag}`,
    icon: Hash,
    checked: current.includes(tag),
    run: () => set(current.includes(tag) ? current.filter((one) => one !== tag) : [...current, tag]),
  }))
}
