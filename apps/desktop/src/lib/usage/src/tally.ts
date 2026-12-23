import { dayOf, settingName, usageName, type UsageStartup, type UsageVia } from '@orden/sync-core'
import { EMPTY, type Tallies, type Tally, usageChoice } from './choice.svelte'

export function takeTallies(before: string): Tallies {
  const all = Object.entries(usageChoice.days.value)
  const taken = all.filter(([day]) => day < before)
  if (taken.length)
    usageChoice.days.change((days) => Object.fromEntries(Object.entries(days).filter(([day]) => day >= before)))
  return Object.fromEntries(taken)
}
function count(make: (tally: Tally) => Partial<Tally>): void {
  const day = dayOf(Date.now())
  usageChoice.days.change((days) => {
    if (!usageChoice.helping) return days
    const tally = days[day] ?? EMPTY
    return { ...days, [day]: { ...tally, ...make(tally) } }
  })
}
const plus = <Counts extends Partial<Record<string, number>>>(counts: Counts | undefined, key: string, by = 1) =>
  ({ ...counts, [key]: (counts?.[key] ?? 0) + by }) as Counts
export function ran(id: string | undefined, via: UsageVia): void {
  const name = id ? usageName(id) : null
  if (name) count(({ commands }) => ({ commands: { ...commands, [name]: plus(commands[name], via) } }))
}
export function changed(key: string | undefined, value: unknown): void {
  const id = key ? settingName(key) : null
  if (!id) return
  const said = typeof value === 'boolean' ? (value ? 'on' : 'off') : typeof value === 'string' ? value : ''
  const name = usageName(said) === said && !said.includes(':') ? said : 'other'
  count(({ settings }) => ({ settings: { ...settings, [id]: plus(settings[id], name) } }))
}
export function stepped(step: string): void {
  const name = usageName(step)
  if (name) count(({ onboarding }) => ({ onboarding: plus(onboarding, name) }))
}
export function spent(kind: 'features' | 'tabs', name: string): void {
  const known = usageName(name)
  if (known) count((tally) => ({ [kind]: plus(tally[kind], known) }))
}
export function started(bucket: UsageStartup): void {
  count(({ startup }) => ({ startup: plus(startup, bucket) }))
}
