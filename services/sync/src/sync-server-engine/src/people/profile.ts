import { cleanPersonName, objectIn } from '../../../sync-server/src/api'
import { personName } from '../spaces/share'
import { avatarIn } from './avatar'

export interface Status {
  emoji: string
  text: string
  until: number | null
}
export type Presence = 'active' | 'away' | 'offline'
export const AVAILABILITIES = ['online', 'away', 'dnd', 'offline'] as const
export type Availability = (typeof AVAILABILITIES)[number]
export const availabilityIn = (value: unknown): Availability => AVAILABILITIES.find((one) => one === value) ?? 'online'
export interface ProfileRow {
  id: string
  email: string
  name: string | null
  avatar: string | null
  bio: string | null
  status: string | null
  zone: string | null
  availability: string
}
export const PROFILE_COLUMNS = 'u.id, u.email, u.name, u.avatar, u.bio, u.status, u.zone, u.availability'
const BIO_LIMIT = 190
const STATUS_LIMIT = 100
const EMOJI_LIMIT = 16
export const NICK_LIMIT = 60
export const AVATAR_BYTES = 100 * 1024
export function statusIn(raw: string | null, now: number): Status | null {
  const held = objectIn(raw)
  if (!held) return null
  const status = statusFrom(held)
  if (!status || (status.until !== null && status.until <= now)) return null
  return status
}
function statusFrom(value: Record<string, unknown>): Status | null | undefined {
  const { emoji, text, until } = value
  if (typeof emoji !== 'string' || emoji.length > EMOJI_LIMIT) return undefined
  if (typeof text !== 'string' || text.length > STATUS_LIMIT) return undefined
  if (until !== null && until !== undefined && !Number.isSafeInteger(until)) return undefined
  const words = cleanPersonName(text)
  if (!emoji.trim() && !words) return null
  return {
    emoji: emoji.trim(),
    text: words,
    until: typeof until === 'number' ? until : null,
  }
}
function isZone(zone: string): boolean {
  if (zone.length > 64) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}
export interface ProfileChanges {
  bio?: string | null
  status?: Status | null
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
  if (Object.hasOwn(fields, 'status')) {
    const value = fields.status
    if (value === null) changes.status = null
    else if (typeof value === 'object' && !Array.isArray(value)) {
      const held = value as Record<string, unknown>
      const status = statusFrom(held)
      if (status === undefined) return { problem: `use at most ${STATUS_LIMIT} characters` }
      if (held.quiet !== undefined && typeof held.quiet !== 'boolean') return { problem: 'quiet must be true or false' }
      changes.status = status
      if (typeof held.quiet === 'boolean') changes.quiet = held.quiet
    } else return { problem: 'status must be an object' }
  }
  if (Object.hasOwn(fields, 'zone')) {
    const value = fields.zone
    if (value !== null && (typeof value !== 'string' || !isZone(value))) {
      return { problem: 'zone must be a time zone' }
    }
    changes.zone = value
  }
  if (Object.hasOwn(fields, 'hidden')) {
    if (typeof fields.hidden !== 'boolean') return { problem: 'hidden must be true or false' }
    changes.hidden = fields.hidden
  }
  if (Object.hasOwn(fields, 'availability')) {
    const value = fields.availability
    if (!AVAILABILITIES.some((one) => one === value)) {
      return { problem: `availability must be one of ${AVAILABILITIES.join(', ')}` }
    }
    changes.availability = availabilityIn(value)
  }
  return { changes }
}
function presentFace(row: ProfileRow) {
  return {
    id: row.id,
    name: personName(row),
    avatar: avatarIn(row.avatar),
  }
}
export function seenPresence(availability: Availability, presence: Presence | null): Presence {
  if (availability === 'offline' || !presence || presence === 'offline') return 'offline'
  return availability === 'away' ? 'away' : presence
}
function presentStatus(row: ProfileRow, now: number) {
  const status = statusIn(row.status, now)
  const quiet = availabilityIn(row.availability) === 'dnd'
  if (status) return { ...status, quiet }
  return quiet ? { emoji: '', text: '', until: null, quiet } : null
}
export function presentProfile(row: ProfileRow, presence: Presence | null, now: number, asker: string) {
  const mine = row.id === asker
  return {
    ...presentFace(row),
    bio: row.bio,
    status: presentStatus(row, now),
    zone: row.zone,
    presence: mine ? (presence ?? 'offline') : seenPresence(availabilityIn(row.availability), presence),
  }
}
export function presentOwnProfile(row: ProfileRow, now: number) {
  const availability = availabilityIn(row.availability)
  return {
    avatar: avatarIn(row.avatar),
    bio: row.bio,
    status: presentStatus(row, now),
    zone: row.zone,
    availability,
    hidden: availability === 'offline',
  }
}
