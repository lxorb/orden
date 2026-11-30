import Bell from 'lucide/dist/esm/icons/bell.mjs'
import BellOff from 'lucide/dist/esm/icons/bell-off.mjs'
import CalendarDays from 'lucide/dist/esm/icons/calendar-days.mjs'
import CalendarRange from 'lucide/dist/esm/icons/calendar-range.mjs'
import CalendarSearch from 'lucide/dist/esm/icons/calendar-search.mjs'
import CalendarX from 'lucide/dist/esm/icons/calendar-x.mjs'
import Clock from 'lucide/dist/esm/icons/clock.mjs'
import Flag from 'lucide/dist/esm/icons/flag.mjs'
import Hash from 'lucide/dist/esm/icons/hash.mjs'
import Timer from 'lucide/dist/esm/icons/timer.mjs'
import TimerOff from 'lucide/dist/esm/icons/timer-off.mjs'
import { addDays, weekday } from '@orden/bases'
import type { Priority, Remind } from '@orden/markdown/task-line'
import { DIVIDER, type MenuEntry } from '../../ui-kit/src/api'
import { dayWords, durationLabel, remindLabel } from './labels'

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
  timed = true,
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
    ...(timed
      ? [
          {
            label: 'Set a time…',
            icon: Clock,
            asks: true,
            run: () => void ask('time', current.time).then((time) => time && set({ due: current.due ?? today, time })),
          },
        ]
      : []),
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
export function remindRows(
  current: readonly Remind[],
  when: When,
  today: string,
  set: (remind: Remind[]) => void,
): MenuEntry[] {
  const has = (one: Remind) => current.some((held) => JSON.stringify(held) === JSON.stringify(one))
  const toggle = (one: Remind) => ({
    label: remindLabel(one, today),
    icon: Bell,
    checked: has(one),
    run: () =>
      set(has(one) ? current.filter((held) => JSON.stringify(held) !== JSON.stringify(one)) : [...current, one]),
  })
  const timed: Remind[] = when.time
    ? [{ before: 0 }, { before: 15 }, { before: 30 }, { before: 60 }]
    : [{ time: '09:00' }]
  const morning: Remind = { at: addDays(when.due ?? today, when.due ? -1 : 1), time: '09:00' }
  return [
    ...timed.map(toggle),
    toggle(morning),
    ...(current.length ? [DIVIDER, { label: 'Remove', icon: BellOff, run: () => set([]) }] : []),
  ]
}
export const durationRows = (current: number | undefined, set: (minutes: number | null) => void): MenuEntry[] => [
  ...[15, 30, 45, 60, 90, 120].map((minutes) => ({
    label: durationLabel(minutes),
    icon: Timer,
    checked: current === minutes,
    run: () => set(minutes),
  })),
  ...(current === undefined ? [] : [DIVIDER, { label: 'Remove', icon: TimerOff, run: () => set(null) }]),
]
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
