import { api, type By, request } from './client'
import { isRecord, isString, sha256 } from '../../platform/src/api'
import type { Availability } from './availability'
import type { Avatar, Presence, Status } from './face'
import { type Person, readPerson, readPresence } from './read'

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
