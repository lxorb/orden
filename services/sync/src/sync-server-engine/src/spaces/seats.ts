import {
  answered,
  arrived,
  askHub,
  type Env,
  forgetEmptyGuest,
  isShared,
  namesItsFolder,
  now,
  SPACE_IS_FULL,
  type Whoever,
} from '../../../sync-server/src/api'
import { roomsRevoked } from '../rooms'
import { prepareSpace } from '../sync2/prepare'
import { type Given, marked, MOST_ITEMS } from './space'

export const PERSON = { space_members: 'email', space_requests: 'email', guest_members: 'guest_id' } as const
export type Seats = keyof typeof PERSON
type Held = Exclude<Seats, 'space_requests'>
export type Place = readonly [space: string, item: string, person: string]
interface Seat {
  role: Given
  joined_at?: number | null
  declined_at?: number | null
}
export const WAITING = 'joined_at is null and declined_at is null'
export const atPlace = (seats: Seats): string => `space_id = ?1 and item = ?2 and ${PERSON[seats]} = ?3`
export const seatsOf = (who: Whoever): [Held, string] =>
  who.kind === 'user' ? ['space_members', who.user.email] : ['guest_members', who.guest.id]
export function seatAt(env: Env, seats: Seats, place: Place): Promise<Seat | null> {
  return env.DB.prepare(`select * from ${seats} where ${atPlace(seats)}`)
    .bind(...place)
    .first<Seat>()
}
export async function dropSeat(env: Env, seats: Seats, place: Place): Promise<boolean> {
  const { meta } = await env.DB.prepare(`delete from ${seats} where ${atPlace(seats)}`)
    .bind(...place)
    .run()
  return meta.changes > 0
}
async function accountAt(env: Env, email: string): Promise<string | null> {
  const row = await env.DB.prepare('select id from users where email = ?').bind(email).first<{ id: string }>()
  return row?.id ?? null
}
export async function seatChanged(
  env: Env,
  seats: Held,
  [space, item, person]: Place,
  role: Given | 'none',
): Promise<void> {
  const who = seats === 'guest_members' ? person : await accountAt(env, person)
  if (!who) return
  await Promise.all([
    roomsRevoked(env, space, [who], role, item),
    askHub(env, who, 'poke', { 'x-orden-space': space, 'x-orden-seq': '0' }),
    askHub(env, who, 'chats', { 'x-orden-space': space }),
  ])
}
export async function takeOut(env: Env, seats: Held, place: Place): Promise<boolean> {
  const gone = await dropSeat(env, seats, place)
  if (seats === 'guest_members') await forgetEmptyGuest(env, place[2])
  await seatChanged(env, seats, place, 'none')
  return gone
}
export async function admit(env: Env, place: Place, role: Given, changesRole = false): Promise<boolean> {
  const seat = env.DB.prepare(
    `insert into space_members (space_id, item, email, role, joined_at, created_at)
     select ?1, ?2, ?3, ?4, ?5, ?5
      where ${roomForMember('?1', '?3', '?2', '?6')} and ${roomForPerson('?1', '?2', '?5', '?3')}
     on conflict(space_id, email, item) do update set
       ${changesRole ? 'role = excluded.role, ' : ''}${arrived('excluded.joined_at')}`,
  ).bind(...place, role, now(), MOST_MEMBERS)
  const [seated] = await startsSharing(env, place[0], place[1], [seat])
  return !!seated?.meta.changes
}
export async function startsSharing(
  env: Env,
  space: string,
  item: string,
  shares: readonly D1PreparedStatement[],
  shown?: string,
): Promise<D1Result[]> {
  if (item) await placed(env, space, item)
  const width = env.DB.prepare(
    `update notes set shares_folder = ${widthOf('notes', '?1', '?3')} where id = ?2 and space_id = ?1`,
  ).bind(space, item, shown ?? null)
  const settled = [marked(env, space, item), answered(env, 'space_id = ? and item = ?', space, item)]
  return (await env.DB.batch([width, ...shares, ...settled])).slice(1, 1 + shares.length)
}
export async function placed(env: Env, space: string, item: string): Promise<void> {
  const unplaced = await env.DB.prepare(
    `select 1 from notes n where n.id = ? and n.name_key is null and ${namesItsFolder('n')}`,
  )
    .bind(item)
    .first()
  if (unplaced) await prepareSpace(env, space)
}
export const widthOf = (n: string, space: string, shown = 'null'): string =>
  `case when case when ${isShared(space, `${n}.id`)} then ${n}.shares_folder = ${n}.folder_id
                  else ${namesItsFolder(n)} and ${n}.folder_id = coalesce(${shown}, ${n}.folder_id) end
        then ${n}.folder_id end`
export const asShown = (item: string, shown: string): string =>
  `(${shown} is null or coalesce((select shares_folder from notes where id = ${item}), '') = ${shown})`
export const WIDTH_CHANGED = 'what is shared with this note has changed, look again'
export const MOST_MEMBERS = 200
export function roomForMember(space: string, email: string, item: string, most: string): string {
  return `((select count(*) from space_members where space_id = ${space} and item = ${item}) < ${most}
          or exists (select 1 from space_members
                      where space_id = ${space} and email = ${email} and item = ${item}))`
}
export const MOST_IN_A_SPACE = 10
export const NO_SEAT_LEFT = `a shared space holds at most ${MOST_IN_A_SPACE} people, the owner included`
const seatedMember = (at: string) =>
  `item = '' and (joined_at is not null or expires_at is null or expires_at >= ${at})`
const seatsIn = (space: string, at: string) =>
  `(1 + (select count(*) from space_members where space_id = ${space} and ${seatedMember(at)})
      + (select count(*) from guest_members
          where space_id = ${space} and item = '' and joined_at is not null and declined_at is null))`
export function roomForPerson(space: string, item: string, at: string, email = "''"): string {
  return `(${item} <> '' or ${seatsIn(space, at)} < ${MOST_IN_A_SPACE}
           or exists (select 1 from space_members
                       where space_id = ${space} and email = ${email} and ${seatedMember(at)}))`
}
export async function seatsUsed(env: Env, spaceId: string): Promise<number> {
  const row = await env.DB.prepare(`select ${seatsIn('?1', '?2')} as used`)
    .bind(spaceId, now())
    .first<{ used: number }>()
  return row?.used ?? 1
}
export const TOO_MANY_ITEMS = 'that is as many notes as one space shares on their own'
const itemsShared = (space: string) =>
  `select item from space_members where space_id = ${space} and item <> ''
   union select item from space_links where space_id = ${space} and item <> '' and mode = 'open'
   union select item from guest_members where space_id = ${space} and item <> ''`
export function roomForItem(space: string, item: string, most: string): string {
  return `(${item} = '' or ${item} in (${itemsShared(space)}) or (select count(*) from (${itemsShared(space)})) < ${most})`
}
export async function noRoom(env: Env, [space, item, person]: Place): Promise<string | null> {
  const room = await env.DB.prepare(
    `select ${roomForPerson('?1', '?2', '?4', '?3')} as seat, ${roomForItem('?1', '?2', '?5')} as item,
            ${roomForMember('?1', '?3', '?2', '?6')} as member`,
  )
    .bind(space, item, person, now(), MOST_ITEMS, MOST_MEMBERS)
    .first<{ seat: number; item: number; member: number }>()
  if (!room?.seat) return NO_SEAT_LEFT
  if (!room.item) return TOO_MANY_ITEMS
  return room.member ? null : SPACE_IS_FULL
}
export const whyFull = async (env: Env, place: Place): Promise<string> => (await noRoom(env, place)) ?? SPACE_IS_FULL
export const roomForAnItem = async (env: Env, space: string, item: string): Promise<boolean> =>
  (await noRoom(env, [space, item, ''])) !== TOO_MANY_ITEMS
