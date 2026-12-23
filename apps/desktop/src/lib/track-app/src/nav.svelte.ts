import type { TimeRange, TimeSpecSeen } from '@orden/contracts'
import type { Component } from 'svelte'
import { dayOf } from '../../platform/src/api'

export type Screen = 'now' | 'day' | 'stats'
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
  readonly Now: Component<{ now: number; onday: (day?: string) => void; onedit: (activity: string) => void }>
  readonly Day: Component<{ now: number; day: string; onday: (day: string) => void; onmanage: () => void }>
  readonly DayPick: Component<{
    open: boolean
    now: number
    day: string
    onpick: (day: string) => void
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
  loadPlaces(): Promise<{ default: Component<{ span: Span; now: number }> }>
  loadTimeline(): Promise<{ default: Component<{ day: string; title: string; now: number }> }>
  readonly Spent: Component<{ drill: Drill; now: number; onedit: () => void; onmanage: () => void }>
  readonly Activities: Component<{ onopen: (activity: string) => void }>
  readonly Activity: Component<{ activity: string }>
  readonly Asks: Component
  readonly reminders: { readonly on: boolean; set(on: boolean): void }
  ticking(): { readonly now: number }
  readSpec(text: string): TimeSpecSeen
  titleOf(range: TimeRange, today: string): string
  undone(redo: boolean): boolean
  refreshed(): Promise<void>
  watchTrack(): () => void
}
const PAGES = { activity: null, activities: false, settings: false, drill: null, places: null, timeline: false }
const KINDS = ['week', 'month', 'year'] as const
export class TrackNav {
  screen = $state<Screen>('now')
  day = $state(dayOf())
  range = $state<TimeRange>({ kind: 'day', at: null })
  untracked = $state(false)
  drill = $state.raw<Drill | null>(null)
  places = $state.raw<Span | null>(null)
  timeline = $state(false)
  settings = $state(false)
  activities = $state(false)
  activity = $state<string | null>(null)
  show(screen: Screen) {
    Object.assign(this, PAGES, { screen })
  }
  showDay(day: string) {
    this.show('day')
    this.day = day
  }
  open({ range, from, to, day }: TimeSpecSeen) {
    const kind = KINDS.find((one) => one === range)
    if (kind) this.range = { kind, at: day }
    else if (range === 'custom' && from !== null && to !== null) this.range = { kind: 'custom', from, to }
    else {
      this.showDay(day ?? dayOf())
      return
    }
    this.show('stats')
  }
}
