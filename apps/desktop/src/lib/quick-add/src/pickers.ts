import CalendarDays from 'lucide/dist/esm/icons/calendar-days.mjs'
import CalendarRange from 'lucide/dist/esm/icons/calendar-range.mjs'
import CalendarSearch from 'lucide/dist/esm/icons/calendar-search.mjs'
import CalendarX from 'lucide/dist/esm/icons/calendar-x.mjs'
import Clock from 'lucide/dist/esm/icons/clock.mjs'
import Flag from 'lucide/dist/esm/icons/flag.mjs'
import Hash from 'lucide/dist/esm/icons/hash.mjs'
import { addDays, weekday } from '@orden/bases'
import type { Priority } from '../../tasks-model/src/api'
import { DIVIDER, type MenuEntry } from '../../ui-kit/src/api'
import { momentWords } from '../../ui-controls/src/api'

export const dayWords = (iso: string, today: string, time?: string | null): string =>
  momentWords(iso, time, today, 'short')
const weekendOf = (today: string) => addDays(today, (6 - weekday(today) + 7) % 7)
export type Ask = (kind: 'date' | 'time', value: string | null) => Promise<string | null>
export function dayRows(
  current: string | null,
  time: string | null,
  today: string,
  set: (day: string | null, time: string | null) => void,
  ask: Ask,
): MenuEntry[] {
  const day = (one: string) => ({
    label: dayWords(one, today),
    icon: CalendarDays,
    checked: current === one,
    run: () => set(one, time),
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
      run: () => void ask('date', current).then((one) => one && set(one, time)),
    },
    {
      label: 'Set a time…',
      icon: Clock,
      asks: true,
      run: () => void ask('time', time).then((one) => one && set(current ?? today, one)),
    },
    ...(current ? [DIVIDER, { label: 'No date', icon: CalendarX, run: () => set(null, null) }] : []),
  ]
}
export const priorityRows = (current: Priority, set: (priority: Priority) => void): MenuEntry[] =>
  ([3, 2, 1, 0] as const).map((priority) => ({
    label: `Priority ${String(4 - priority)}`,
    icon: Flag,
    checked: current === priority,
    run: () => set(priority),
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
