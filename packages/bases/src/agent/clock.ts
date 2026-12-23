import type { Context } from '../types'

export function clockOf(now: Date, zone?: string): Pick<Context, 'today' | 'now' | 'zone'> {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      ...(zone ? { timeZone: zone } : {}),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  )
  const today = `${parts.year}-${parts.month}-${parts.day}`
  const clock = { today, now: `${today}T${parts.hour}:${parts.minute}:${parts.second}` }
  return zone ? { ...clock, zone } : clock
}
