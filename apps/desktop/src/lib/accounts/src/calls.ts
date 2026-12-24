import { api, type By, request } from './client'
import { isBoolean, isNumber, isRecord, isString, sha256 } from '../../platform/src/api'
import type { Availability } from './availability'
import type { Avatar, Presence, Status } from './face'
import type { Seats } from './routes'

export interface Person {
  id: string
  name: string
  avatar: Avatar | null
  bio: string | null
  status: Status | null
  zone: string | null
  presence: Presence
}
const HASH = /^[a-f0-9]{64}$/
const textOrNull = (value: unknown): string | null => (isString(value) ? value : null)
function readAvatar(value: unknown): Avatar | null {
  if (!isRecord(value)) return null
  const { s, l } = value
  return isString(s) && isString(l) && HASH.test(s) && HASH.test(l) ? { s, l } : null
}
function readStatus(value: unknown): Status | null {
  if (!isRecord(value)) return null
  const { emoji, text, until, quiet } = value
  if (!isString(emoji) || !isString(text)) return null
  return {
    emoji,
    text,
    until: isNumber(until) ? until : null,
    quiet: isBoolean(quiet) ? quiet : false,
  }
}
function readPresence(value: unknown): Presence {
  return value === 'active' || value === 'away' ? value : 'offline'
}
export function readPerson(value: unknown): Person | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.name)) return null
  return {
    id: value.id,
    name: value.name,
    avatar: readAvatar(value.avatar),
    bio: textOrNull(value.bio),
    status: readStatus(value.status),
    zone: textOrNull(value.zone),
    presence: readPresence(value.presence),
  }
}
const count = (value: unknown): value is number => isNumber(value) && Number.isInteger(value) && value >= 0
export function readSeats(value: unknown): Seats | null {
  if (!isRecord(value)) return null
  const { used, most } = value
  return count(used) && count(most) && most > 0 ? { used, most } : null
}
export interface ProfileChanges {
  bio?: string | null
  status?: Omit<Status, 'quiet'> | null
  zone?: string | null
  availability?: Availability
}
export interface OwnProfile {
  avatar: Avatar | null
  bio: string | null
  status: Status | null
  zone: string | null
  availability?: Availability
  hidden: boolean
}
const ids = (list: readonly string[]) => list.map(encodeURIComponent).join(',')
export async function fetchPeople(token: By, list: readonly string[]): Promise<Person[]> {
  const answer = await request<unknown>(`/v2/people?ids=${ids(list)}`, { token })
  const people = isRecord(answer) && Array.isArray(answer.people) ? answer.people : []
  return people.map(readPerson).filter((one): one is Person => one !== null)
}
export async function fetchPresence(token: By, list: readonly string[]): Promise<Record<string, Presence>> {
  const answer = await request<unknown>(`/v2/presence?ids=${ids(list)}`, { token })
  const said = isRecord(answer) && isRecord(answer.presence) ? answer.presence : {}
  return Object.fromEntries(Object.entries(said).map(([id, state]) => [id, readPresence(state)]))
}
async function profileOf(path: string, options: Parameters<typeof request>[1]): Promise<OwnProfile> {
  return (await request<{ profile: OwnProfile }>(path, options)).profile
}
export const saveProfile = (token: By, body: ProfileChanges) =>
  profileOf('/v2/me/profile', { method: 'PUT', token, body })
export async function sendPicture(token: By, { type, bytes }: { type: string; bytes: ArrayBuffer }): Promise<string> {
  const hash = await sha256(bytes)
  await api.putBlob(token, hash, type, bytes)
  return hash
}
export const saveAvatar = (token: By, body: Avatar) => profileOf('/v2/me/avatar', { method: 'PUT', token, body })
export const dropAvatar = (token: By) => profileOf('/v2/me/avatar', { method: 'DELETE', token })
export async function fetchNicks(token: By, space: string): Promise<Record<string, string>> {
  const answer = await request<unknown>(`/v2/spaces/${encodeURIComponent(space)}/nicks`, {
    token,
  })
  const said = isRecord(answer) && isRecord(answer.nicks) ? answer.nicks : {}
  return Object.fromEntries(Object.entries(said).filter((entry): entry is [string, string] => isString(entry[1])))
}
export async function saveNick(token: By, space: string, nick: string): Promise<string | null> {
  const answer = await request<{ nick: string | null }>(`/v2/spaces/${encodeURIComponent(space)}/nick`, {
    method: 'PUT',
    token,
    body: { nick },
  })
  return answer.nick
}
