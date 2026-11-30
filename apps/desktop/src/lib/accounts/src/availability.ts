import type { Presence, Status } from './face'

export const AVAILABILITIES = ['online', 'away', 'dnd', 'offline'] as const
export type Availability = (typeof AVAILABILITIES)[number]
export const AVAILABILITY_WORDS: Record<Availability, string> = {
  online: 'Online',
  away: 'Away',
  dnd: 'Do not disturb',
  offline: 'Offline',
}
export const AVAILABILITY_INK: Record<Availability, string> = {
  online: 'var(--success)',
  away: 'var(--callout-warning)',
  dnd: 'var(--danger)',
  offline: 'var(--muted)',
}
export function readAvailability(value: unknown): Availability {
  return AVAILABILITIES.find((one) => one === value) ?? 'online'
}
export function availabilityOf(
  user: {
    availability?: Availability | undefined
    hidden?: boolean | undefined
    status?: Status | null | undefined
  } | null,
): Availability {
  if (!user) return 'offline'
  if (user.availability) return readAvailability(user.availability)
  return user.hidden ? 'offline' : user.status?.quiet ? 'dnd' : 'online'
}
export function presenceOfMine(availability: Availability): Presence {
  return availability === 'offline' ? 'offline' : availability === 'away' ? 'away' : 'active'
}
