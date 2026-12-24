import type { IconNode } from 'lucide'
import type { Presence, Status } from './face'

export const AVAILABILITIES = ['online', 'away', 'dnd', 'offline'] as const
export type Availability = (typeof AVAILABILITIES)[number]
const shape = (d: string): IconNode => [['path', { d, fill: 'currentColor', stroke: 'none', 'fill-rule': 'evenodd' }]]
export const AVAILABILITY_LOOKS: Record<Availability, { label: string; tint: string; icon: IconNode }> = {
  online: {
    label: 'Online',
    tint: 'var(--success)',
    icon: shape('M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18Z'),
  },
  away: {
    label: 'Away',
    tint: 'var(--callout-warning)',
    icon: shape('M11.485 3.015A9 9 0 1 1 3.015 11.485A6 6 0 0 0 11.485 3.015Z'),
  },
  dnd: {
    label: 'Do not disturb',
    tint: 'var(--danger)',
    icon: shape('M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18ZM7.5 10.25h9a1.75 1.75 0 0 1 0 3.5h-9a1.75 1.75 0 0 1 0-3.5Z'),
  },
  offline: {
    label: 'Offline',
    tint: 'var(--muted)',
    icon: shape('M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18ZM12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9Z'),
  },
}
export const AVAILABILITY_DETAILS: Partial<Record<Availability, string>> = {
  dnd: 'You won’t get notifications',
  offline: 'You’ll appear offline',
}
export function stands(status: { until: number | null } | null | undefined, now: number): boolean {
  return !!status && (status.until === null || status.until > now)
}
export function shownAvailability(presence: Presence | null, status: Status | null | undefined): Availability | null {
  if (!presence || presence === 'offline') return null
  if (status?.quiet) return 'dnd'
  return presence === 'away' ? 'away' : 'online'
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
export function wornAvailability(user: Parameters<typeof availabilityOf>[0], here: Presence): Availability {
  const chosen = availabilityOf(user)
  if (here === 'offline') return 'offline'
  return chosen === 'online' && here === 'away' ? 'away' : chosen
}
export function presenceOfMine(availability: Availability): Presence {
  return availability === 'offline' ? 'offline' : availability === 'away' ? 'away' : 'active'
}
