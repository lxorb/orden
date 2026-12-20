import type { TimeRange, TimeSpecSeen } from '@orden/contracts'
import type { Component } from 'svelte'
import { midnightOf } from '../../platform/src/api'

export type Screen = 'now' | 'day' | 'goals' | 'stats'
export const WIDE = 600
export interface Span {
  readonly from: number
  readonly to: number
}
export interface Drill {
  readonly activity: string
  readonly from: number
  readonly to: number
}
export interface TrackParts {
  readonly Now: Component<{ now: number; onedit: (activity: string) => void }>
  readonly Day: Component<{ now: number; day: number; onday: (day: number) => void; onmanage: () => void }>
  readonly Goals: Component<{ now: number; onmanage: () => void }>
  readonly DayPick: Component<{
    open: boolean
    now: number
    day: number
    onpick: (day: number) => void
    onclose: () => void
  }>
  readonly Stats: Component<{
    now: number
    range: TimeRange
    untracked: boolean
    onrange: (range: TimeRange) => void
    onuntracked: (on: boolean) => void
    onpick: (drill: Drill) => void
    onplaces: (span: Span) => void
  }>
  loadData(): Promise<{
    exportCsv(): Promise<string | null>
    exportJson(): Promise<string | null>
    importJson(): Promise<string | null>
  }>
  loadPlaces(): Promise<{ default: Component<{ span: Span; now: number; onback: () => void }> }>
  loadTimeline(): Promise<{ default: Component<{ day: number; title: string; now: number; onback: () => void }> }>
  readonly Spent: Component<{ drill: Drill; now: number; onback: () => void; onedit: () => void; onmanage: () => void }>
  readonly Activities: Component<{ onback: () => void; onopen: (activity: string) => void }>
  readonly Activity: Component<{ activity: string; onback: () => void }>
  readonly Asks: Component
  readonly reminders: { readonly on: boolean; set(on: boolean): void }
  ticking(): { readonly now: number }
  readSpec(text: string): TimeSpecSeen
  undone(redo: boolean): boolean
  refreshed(): Promise<void>
  watchTrack(): () => void
}
export interface Shown {
  readonly screen: Screen
  readonly drill: Drill | null
  readonly places: Span | null
  readonly timeline: boolean
  readonly settings: boolean
  readonly activities: boolean
  readonly activity: string | null
}
export function backOf(shown: Shown): Partial<Shown> | null {
  if (shown.activity !== null) return { activity: null }
  if (shown.activities) return { activities: false }
  if (shown.settings) return { settings: false }
  if (shown.drill !== null) return { drill: null }
  if (shown.places !== null) return { places: null }
  if (shown.timeline) return { timeline: false }
  if (shown.screen !== 'now') return { screen: 'now' }
  return null
}
const KINDS = ['week', 'month', 'year'] as const
export function specOf(spec: TimeSpecSeen): { screen: Screen; day: number | null; range: TimeRange | null } {
  if (spec.range === 'custom' && spec.from !== null && spec.to !== null)
    return {
      screen: 'stats',
      day: null,
      range: { kind: 'custom', from: midnightOf(spec.from), to: midnightOf(spec.to) },
    }
  const kind = KINDS.find((one) => one === spec.range)
  if (kind) return { screen: 'stats', day: null, range: { kind, at: spec.day === null ? null : midnightOf(spec.day) } }
  return { screen: 'day', day: spec.day === null ? null : midnightOf(spec.day), range: null }
}
export class TrackNav {
  screen = $state<Screen>('now')
  day = $state(midnightOf(Date.now()))
  range = $state<TimeRange>({ kind: 'day', at: null })
  untracked = $state(false)
  drill = $state<Drill | null>(null)
  places = $state<Span | null>(null)
  timeline = $state(false)
  settings = $state(false)
  activities = $state(false)
  activity = $state<string | null>(null)
  get deep(): boolean {
    return backOf(this) !== null
  }
  get paged(): boolean {
    return (
      this.drill !== null ||
      this.places !== null ||
      this.timeline ||
      this.settings ||
      this.activities ||
      this.activity !== null
    )
  }
  show(screen: Screen) {
    this.screen = screen
    this.drill = null
    this.places = null
    this.timeline = false
    this.settings = false
    this.activities = false
    this.activity = null
  }
  showDay(day: number) {
    this.show('day')
    this.day = midnightOf(day)
  }
  back(): boolean {
    const step = backOf(this)
    if (!step) return false
    Object.assign(this, step)
    return true
  }
  open(spec: TimeSpecSeen) {
    const to = specOf(spec)
    if (to.range) this.range = to.range
    if (to.screen === 'day') this.showDay(to.day ?? Date.now())
    else this.show(to.screen)
  }
}
