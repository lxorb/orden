import { dayOf, daysBetween, MOST_USAGE_EVENTS, USAGE_DAYS_KEPT, type UsageEvent } from '@orden/sync-core'
import { ApiError } from '../../accounts/src/api'
import { usageChoice } from './choice.svelte'

export const MOST_QUEUED = 2 * (USAGE_DAYS_KEPT + 1)
const keyOf = (event: UsageEvent) => `${event.kind} ${event.day}`
const without = (queue: readonly UsageEvent[], some: readonly UsageEvent[]) => {
  const keys = new Set(some.map(keyOf))
  return queue.filter((one) => !keys.has(keyOf(one)))
}
export function enqueue(events: readonly UsageEvent[]): void {
  const today = dayOf(Date.now())
  usageChoice.queue.change((queue) =>
    usageChoice.helping
      ? [...without(queue, events), ...events]
          .filter((one) => daysBetween(one.day, today) <= USAGE_DAYS_KEPT)
          .slice(-MOST_QUEUED)
      : [],
  )
}
export type Release = 'stable' | 'unstable' | null
export function release(): Release {
  return __ORDEN_RELEASE__
}
export function sendable(build: { release: Release; held: boolean }): boolean {
  return build.release !== null && !build.held
}
export async function flush(post: (events: readonly UsageEvent[]) => Promise<unknown>): Promise<void> {
  for (;;) {
    const events = usageChoice.queue.value.slice(0, MOST_USAGE_EVENTS)
    if (!events.length) return
    try {
      await post(events)
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 400)) return
    }
    usageChoice.queue.change((queue) => without(queue, events))
  }
}
