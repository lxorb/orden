import { retried } from '../../../ui-kit/src/api'
export { default as Activities } from './ActivitiesPage.svelte'
export { default as Activity } from './ActivityPage.svelte'
export { default as Asks } from './Asks.svelte'
export { default as Now } from './Now.svelte'
export { default as Day } from './Day.svelte'
export { default as DayPick } from './DayPick.svelte'
export { default as Goals } from './Goals.svelte'
export { default as Spent } from './Spent.svelte'
export { default as Stats } from './Stats.svelte'
export const loadPlaces = /* @__PURE__ */ retried(() => import('./Places.svelte'))
export const loadTimeline = /* @__PURE__ */ retried(() => import('./Timeline.svelte'))
export const loadData = () => import('./data')
export { readSpec } from '../spec'
export { ticking } from '../watched.svelte'
export { undone } from '../edit'
export type { StatsRange } from './range'
import { time } from '../time.svelte'
export { watchTrack } from './bridge.svelte'
export const reminders = {
  get on() {
    return time.reminding
  },
  set: (on: boolean) => time.remind(on),
}
export const refreshed = (): Promise<void> => time.exchange()
