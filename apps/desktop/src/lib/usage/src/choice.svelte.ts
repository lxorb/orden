import type { UsageEvent, UsageStartup, UsageVia } from '@orden/sync-core'
import { usageEventOf } from '@orden/sync-core'
import { afterQuiet, asRecord, isRecord, Kept, parsed } from '../../platform/src/api'

export interface Tally {
  commands: Record<string, Partial<Record<UsageVia, number>>>
  features: Record<string, number>
  tabs: Record<string, number>
  settings: Record<string, Record<string, number>>
  onboarding: Record<string, number>
  startup: Partial<Record<UsageStartup, number>>
}
export type Tallies = Readonly<Record<string, Tally>>
export const EMPTY: Tally = { commands: {}, features: {}, tabs: {}, settings: {}, onboarding: {}, startup: {} }
interface Usage {
  readonly install: string | null
  readonly days: Tallies
  readonly queue: readonly UsageEvent[]
  readonly pinged: string | null
}
const SAVED_AFTER = 2000
const NOTHING: Usage = { install: null, days: {}, queue: [], pinged: null }
function talliesIn(saved: unknown): Tallies {
  if (!isRecord(saved)) return {}
  return Object.fromEntries(
    Object.entries(saved).flatMap(([day, one]) =>
      /^\d{4}-\d{2}-\d{2}$/.test(day) && isRecord(one) ? [[day, { ...EMPTY, ...one }]] : [],
    ),
  )
}
function eventsIn(saved: unknown): readonly UsageEvent[] {
  if (!Array.isArray(saved)) return []
  return saved.flatMap((one) => {
    const event = usageEventOf(one)
    return typeof event === 'string' ? [] : [event]
  })
}
function freshInstall(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return [...bytes].map((one) => one.toString(16).padStart(2, '0')).join('')
}
const installIn = (saved: unknown) => (typeof saved === 'string' && /^[0-9a-f]{32}$/.test(saved) ? saved : null)
function usageIn(saved: unknown): Usage {
  const { install, days, queue, pinged } = asRecord(saved)
  return {
    install: installIn(install),
    days: talliesIn(days),
    queue: eventsIn(queue),
    pinged: typeof pinged === 'string' ? pinged : null,
  }
}
const withCounts = (usage: Usage, counts: readonly ((days: Tallies) => Tallies)[]): Usage => ({
  ...usage,
  days: counts.reduce((days, make) => make(days), usage.days),
})
class UsageChoice {
  private readonly helps = new Kept('orden:usage-help', (saved) => saved !== false)
  private readonly kept = new Kept('orden:usage', usageIn, {
    form: { read: parsed, text: (usage) => (usage === NOTHING ? null : JSON.stringify(usage)) },
  })
  private counts: ((days: Tallies) => Tallies)[] = []
  private readonly counted = afterQuiet(() => this.change(() => ({})), SAVED_AFTER)
  constructor() {
    if (!this.helping) this.clear()
  }
  private clear(): void {
    this.counts = []
    this.kept.change(() => NOTHING)
  }
  get helping(): boolean {
    return this.helps.value
  }
  setHelping(on: boolean): void {
    this.helps.change(() => on)
    if (!on) this.clear()
  }
  get now(): Usage {
    return withCounts(this.kept.value, this.counts)
  }
  count(make: (days: Tallies) => Tallies): void {
    if (!this.helping) return
    this.counts.push(make)
    this.counted()
  }
  change(make: (was: Usage) => Partial<Usage>): void {
    const { counts } = this
    this.counts = []
    this.kept.change((was) => {
      if (!this.helping) return NOTHING
      const now = withCounts(was, counts)
      return { ...now, ...make(now) }
    })
  }
  install(): string {
    const made = freshInstall()
    this.change(({ install }) => ({ install: install ?? made }))
    return this.now.install ?? made
  }
}
export const usageChoice = new UsageChoice()
