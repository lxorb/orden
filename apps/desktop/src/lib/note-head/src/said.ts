import type { Update } from '../../history/src/api'

const someone = (who: string) => who.trim() || 'Someone'
export function saidOf(update: Update): string {
  const by = someone(update.who)
  switch (update.kind) {
    case 'created':
      return `Created by ${by}`
    case 'edited':
      return `Edited by ${by}`
    case 'renamed':
      return update.from ? `Renamed from ${update.from}` : `Renamed by ${by}`
    case 'locked':
      return `Locked by ${by}`
    case 'unlocked':
      return `Unlocked by ${by}`
    case 'archived':
      return `Archived by ${by}`
    case 'unarchived':
      return `Unarchived by ${by}`
    case 'shared':
      return update.to === 'link' ? `Link shared by ${by}` : `Shared with ${update.to ?? 'someone'}`
    case 'unshared':
      return update.to === 'link' ? `Link closed by ${by}` : `Unshared with ${update.to ?? 'someone'}`
    case 'published':
      return `Published by ${by}`
    case 'unpublished':
      return `Unpublished by ${by}`
    case 'restored':
      return `Restored by ${by}`
  }
}
export function whenOf(at: number, now = new Date()): string {
  const then = new Date(at)
  const time = then.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })
  const day = (one: Date) => new Date(one.getFullYear(), one.getMonth(), one.getDate()).getTime()
  const apart = Math.round((day(now) - day(then)) / 86_400_000)
  if (apart === 0) return `Today at ${time}`
  if (apart === 1) return `Yesterday at ${time}`
  const date = then.toLocaleDateString('en', {
    month: 'short',
    day: 'numeric',
    ...(then.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  })
  return `${date} at ${time}`
}
export function wordsIn(text: string): number {
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, '')
  return body.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0
}
