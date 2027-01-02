import { isObject, isZone } from '../../../sync-server/src/api'
import { personName } from '../spaces/share'
import { avatarIn } from './avatar'

export type Presence = 'active' | 'away' | 'offline'
export const AVAILABILITIES = ['online', 'away', 'dnd', 'offline'] as const
export type Availability = (typeof AVAILABILITIES)[number]
const availabilityIn = (value: unknown): Availability => AVAILABILITIES.find((one) => one === value) ?? 'online'
export interface ProfileRow {
  id: string
  email: string
  name: string | null
  avatar: string | null
  bio: string | null
  zone: string | null
  availability: string
}
export interface OwnProfileRow extends ProfileRow {
  setup_owed: number | null
}
export const PROFILE_COLUMNS = 'u.id, u.email, u.name, u.avatar, u.bio, u.zone, u.availability'
const BIO_LIMIT = 190
const ZONE_LIMIT = 64
export const AVATAR_BYTES = 100 * 1024
export interface ProfileChanges {
  bio?: string | null
  zone?: string | null
  availability?: Availability
  hidden?: boolean
  quiet?: boolean
}
export function availabilityAfter(was: Availability, changes: ProfileChanges): Availability {
  if (changes.availability) return changes.availability
  if (changes.hidden === true) return 'offline'
  if (was === 'offline' && changes.hidden !== false) return was
  if (changes.quiet === true) return 'dnd'
  if (was === 'offline' || (was === 'dnd' && changes.quiet === false)) return 'online'
  return was
}
export function profileChanges(fields: Record<string, unknown>): { changes: ProfileChanges } | { problem: string } {
  const changes: ProfileChanges = {}
  if (Object.hasOwn(fields, 'bio')) {
    const value = fields.bio
    if (value !== null && typeof value !== 'string') return { problem: 'bio must be text' }
    const kept = value === null ? '' : value.replace(/(?!\n)\p{Cc}/gu, '').trim()
    if (kept.length > BIO_LIMIT) return { problem: `use at most ${BIO_LIMIT} characters` }
    changes.bio = kept || null
  }
  if (isObject(fields.status) && typeof fields.status.quiet === 'boolean') changes.quiet = fields.status.quiet
  if (Object.hasOwn(fields, 'zone')) {
    const value = fields.zone
    if (value !== null && (typeof value !== 'string' || value.length > ZONE_LIMIT || !isZone(value))) {
      return { problem: 'zone must be a time zone' }
    }
    changes.zone = value
  }
  if (Object.hasOwn(fields, 'hidden')) {
    if (typeof fields.hidden !== 'boolean') return { problem: 'hidden must be true or false' }
    changes.hidden = fields.hidden
  }
  if (Object.hasOwn(fields, 'availability')) {
    const chosen = AVAILABILITIES.find((one) => one === fields.availability)
    if (!chosen) return { problem: `availability must be one of ${AVAILABILITIES.join(', ')}` }
    changes.availability = chosen
  }
  return { changes }
}
export function seenPresence(availability: Availability, presence: Presence | null): Presence {
  if (availability === 'offline' || !presence || presence === 'offline') return 'offline'
  return availability === 'away' ? 'away' : presence
}
const statusForApp024 = (quiet: boolean) => (quiet ? { emoji: '', text: '', until: null, quiet } : null)
export function presentProfile(row: ProfileRow, presence: Presence | null, asker: string) {
  const mine = row.id === asker
  const availability = availabilityIn(row.availability)
  const quiet = availability === 'dnd'
  return {
    id: row.id,
    name: personName(row),
    avatar: avatarIn(row.avatar),
    bio: row.bio,
    quiet,
    status: statusForApp024(quiet),
    zone: row.zone,
    presence: mine ? (presence ?? 'offline') : seenPresence(availability, presence),
  }
}
export function presentOwnProfile(row: OwnProfileRow) {
  const availability = availabilityIn(row.availability)
  return {
    avatar: avatarIn(row.avatar),
    bio: row.bio,
    status: statusForApp024(availability === 'dnd'),
    zone: row.zone,
    availability,
    hidden: availability === 'offline',
    ...(row.setup_owed ? { setupOwed: true as const } : {}),
  }
}
