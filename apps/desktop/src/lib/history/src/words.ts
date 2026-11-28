import { localDate } from '../../platform/src/api'
import type { Update } from './api'

export function doing(update: Update): string {
  const link = update.to === 'link'
  switch (update.kind) {
    case 'created':
      return 'created it'
    case 'edited':
      return 'edited'
    case 'renamed':
      return update.from ? `renamed it from ${update.from}` : 'renamed it'
    case 'locked':
      return 'locked the page'
    case 'unlocked':
      return 'unlocked the page'
    case 'archived':
      return 'archived it'
    case 'unarchived':
      return 'unarchived it'
    case 'shared':
      return link ? 'opened it to anyone with the link' : update.to ? `shared it with ${update.to}` : 'shared it'
    case 'unshared':
      return link ? 'closed the link' : update.to ? `stopped sharing with ${update.to}` : 'stopped sharing it'
    case 'published':
      return 'published it'
    case 'unpublished':
      return 'unpublished it'
    case 'restored':
      return 'restored an earlier version'
  }
}
export const gist = (update: Update): string =>
  update.kind === 'edited' ? `${update.changes} ${update.changes === 1 ? 'change' : 'changes'}` : ''
const DAY = 24 * 60 * 60 * 1000
const dayStart = (at: number): number => new Date(at).setHours(0, 0, 0, 0)
export function dayOf(at: number, now = Date.now()): string {
  const days = Math.round((dayStart(now) - dayStart(at)) / DAY)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear()
  return localDate(
    at,
    sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' },
  )
}
export const timeOf = (at: number): string => localDate(at, { timeStyle: 'short' })
