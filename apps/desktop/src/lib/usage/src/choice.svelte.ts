import type { UsageEvent, UsageStartup, UsageVia } from '@orden/sync-core'
import { usageEventOf } from '@orden/sync-core'
import { isRecord, Kept } from '../../platform/src/api'

export interface Tally {
  commands: Record<string, Partial<Record<UsageVia, number>>>
  features: Record<string, number>
  tabs: Record<string, number>
  settings: Record<string, Record<string, number>>
  onboarding: Record<string, number>
  startup: Partial<Record<UsageStartup, number>>
}
export type Tallies = Readonly<Record<string, Tally>>
const SAVED_AFTER = 2000
export const EMPTY: Tally = { commands: {}, features: {}, tabs: {}, settings: {}, onboarding: {}, startup: {} }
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
class UsageChoice {
  private readonly helps = new Kept('orden:usage-help', (saved) => saved !== false)
  private readonly installed = new Kept('orden:usage-install', installIn)
  readonly days = new Kept('orden:usage-days', talliesIn, { settling: SAVED_AFTER })
  readonly queue = new Kept('orden:usage-queue', eventsIn)
  get helping(): boolean {
    return this.helps.value
  }
  setHelping(on: boolean): void {
    this.helps.change(() => on)
    if (on) return
    this.installed.change(() => null)
    this.days.change(() => ({}))
    this.queue.change(() => [])
  }
  install(): string {
    const made = freshInstall()
    this.installed.change((held) => held ?? made)
    return this.installed.value ?? made
  }
}
export const usageChoice = new UsageChoice()
