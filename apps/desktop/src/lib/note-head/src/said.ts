import type { Update } from '../../history/src/api'

export function saidOf({ kind, who, from, to }: Update): string {
  if (kind === 'renamed' && from) return `Renamed from ${from}`
  if ((kind === 'shared' || kind === 'unshared') && to !== 'link') {
    return `${kind === 'shared' ? 'Shared' : 'Unshared'} with ${to ?? 'someone'}`
  }
  const what = kind === 'shared' ? 'link shared' : kind === 'unshared' ? 'link closed' : kind
  return `${what.charAt(0).toUpperCase()}${what.slice(1)} by ${who.trim() || 'Someone'}`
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
