import type { Event } from '@orden/chats'
import type { Scheduled } from './shapes'

export interface Step {
  message: string
  held: Scheduled | null
}
export function stepOf(event: Event): Step[] {
  if (event.kind === 'schedule') {
    const { id, sendAt, post } = event
    return [{ message: post.message, held: { id, sendAt, post } }]
  }
  if (event.kind === 'post') return [{ message: event.message, held: null }]
  return event.kind === 'delete' ? [{ message: event.target, held: null }] : []
}
export function scheduledAfter(told: readonly Scheduled[], steps: readonly Step[]): Scheduled[] {
  const now = new Map(told.map((one) => [one.post.message, one]))
  for (const { message, held } of steps) {
    if (held) now.set(message, held)
    else now.delete(message)
  }
  return [...now.values()].sort((a, b) => a.sendAt - b.sendAt)
}
