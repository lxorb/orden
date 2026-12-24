import {
  answered,
  arrived,
  askHub,
  type Env,
  isShared,
  namesItsFolder,
  now,
  seatFor,
  seatsGone,
  SPACE_IS_FULL,
  tellHubs,
  type Whoever,
} from '../../../sync-server/src/api'
import { type Telling, telling, UNTOLD } from '../activity'
import { roomsRevoked } from '../rooms'
import { prepareSpace } from '../sync2/prepare'
import { type Given, marked, MOST_ITEMS } from './space'

export const PERSON = { space_members: 'email', space_requests: 'email', guest_members: 'guest_id' } as const
export type Seats = keyof typeof PERSON
type Held = Exclude<Seats, 'space_requests'>
export type Place = readonly [space: string, item: string, person: string]
interface Seat {
  item: string
  role: Given
  admin?: number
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
export function seatGiving(env: Env, place: Place, role: Given): Promise<Seat | null> {
  return env.DB.prepare(`select seat.* ${seatFor('?1', '?2', '?3', '?4')} order by seat.role = 'write' desc limit 1`)
    .bind(...place, role)
    .first<Seat>()
}
export async function dropRequest(env: Env, place: Place): Promise<void> {
  await env.DB.prepare(`delete from space_requests where ${atPlace('space_requests')}`)
    .bind(...place)
    .run()
}
async function accountAt(env: Env, email: string): Promise<string | null> {
  const row = await env.DB.prepare('select id from users where email = ?').bind(email).first<{ id: string }>()
  return row?.id ?? null
}
async function tellSeated(env: Env, seats: Held, [space, item, person]: Place, role: Given | 'none'): Promise<void> {
  const who = seats === 'guest_members' ? person : await accountAt(env, person)
  if (!who) return
  const owner = await env.DB.prepare('select user_id from spaces where id = ?').bind(space).first<{ user_id: string }>()
  await Promise.all([
    roomsRevoked(env, space, [who], role, item),
    tellHubs(env, owner ? [who, owner.user_id] : [who], 'poke', { 'x-orden-space': space, 'x-orden-seq': '0' }),
    askHub(env, who, 'chats', { 'x-orden-space': space }),
  ])
}
const heldBy = (seats: Held, seat: Seat | null): Given | 'none' =>
  seat && (seats === 'space_members' || seat.joined_at) ? seat.role : 'none'
interface Reseated {
  wrote: boolean
  before: Seat | null
  after: Seat | null
}
export interface Said {
  by: string
  to: string
  role?: Given
}
const HELD = {
  space_members: 'space_members where space_id = ?2 and item = ?3 and email = ?4',
  guest_members: 'guest_members where space_id = ?2 and item = ?3 and guest_id = ?4 and joined_at is not null',
  space_links: "space_links where space_id = ?2 and item = ?3 and ?4 = 'link' and mode = 'open'",
}
export function sharing(env: Env, held: keyof typeof HELD, place: Place, said?: Said): Telling {
  const [space, note] = place
  if (!said || !note) return UNTOLD
  const { by, ...detail } = said
  const line = { space, note, by, detail }
  const { role } = said
  return role
    ? telling(env, [{ ...line, kind: 'shared' }], `exists (select 1 from ${HELD[held]} and role = ?5)`, ...place, role)
    : telling(env, [{ ...line, kind: 'unshared' }], `not exists (select 1 from ${HELD[held]})`, ...place)
}
async function written(
  env: Env,
  seats: Held,
  place: Place,
  writes: readonly D1PreparedStatement[],
  said?: Said,
  first: readonly D1PreparedStatement[] = [],
): Promise<Reseated> {
  const [space, item, person] = place
  const seat = env.DB.prepare(`select * from ${seats} where ${atPlace(seats)}`).bind(...place)
  const lines = sharing(env, seats, place, said)
  const ahead = [...first, ...lines.ahead]
  const requests = answered(env, 'space_id = ? and email = ?', space, person)
  const settled = [...lines.behind, marked(env, space, item), requests]
  const done = await env.DB.batch<Seat>([seat, ...ahead, ...writes, ...settled, seat])
  const before = done[0]?.results[0] ?? null
  const after = done.at(-1)?.results[0] ?? null
  const role = heldBy(seats, after)
  const same = role === heldBy(seats, before) && after?.admin === before?.admin
  if (!same || !after?.joined_at !== !before?.joined_at) await tellSeated(env, seats, place, role)
  return { wrote: !!done[ahead.length + 1]?.meta.changes, before, after }
}
export async function reseat(
  env: Env,
  seats: Held,
  place: Place,
  writes: readonly D1PreparedStatement[],
  { said, shown, ahead = [] }: { said?: Said; shown?: string | undefined; ahead?: readonly D1PreparedStatement[] } = {},
): Promise<Reseated> {
  const first = [...ahead, ...(await widthFor(env, place[0], place[1], shown))]
  return await written(env, seats, place, writes, said, first)
}
export function capped(env: Env, seats: Held, [space, item, person]: Place, to: Given): D1PreparedStatement[] {
  if (item || to === 'write') return []
  return [
    env.DB.prepare(
      `update ${seats} set role = 'read' where space_id = ?1 and ${PERSON[seats]} = ?2 and item <> '' and exists (
         select 1 from ${seats} whole
          where whole.space_id = ?1 and whole.${PERSON[seats]} = ?2 and whole.item = '' and whole.role = 'write')`,
    ).bind(space, person),
  ]
}
export async function amend(
  env: Env,
  seats: Held,
  place: Place,
  set: string,
  given: readonly (string | number)[],
  only = 'true',
  ahead: readonly D1PreparedStatement[] = [],
): Promise<Reseated> {
  const update = env.DB.prepare(`update ${seats} set ${set} where ${atPlace(seats)} and ${only}`)
  return await written(env, seats, place, [update.bind(...place, ...given)], undefined, ahead)
}
export async function takeOut(env: Env, seats: Held, place: Place, said?: Said): Promise<void> {
  const which = atPlace(seats)
  const gone =
    seats === 'guest_members'
      ? seatsGone(env, which, ...place)
      : [env.DB.prepare(`delete from ${seats} where ${which}`).bind(...place)]
  const { before } = await written(env, seats, place, gone, said)
  if (!before) await tellSeated(env, seats, place, 'none')
}
export async function admit(env: Env, place: Place, role: Given, approval?: Said): Promise<Reseated | null> {
  const write = env.DB.prepare(
    `insert into space_members (space_id, item, email, role, joined_at, created_at)
     select ?1, ?2, ?3, ?4, ?5, ?5
      where ${roomForMember('?1', '?3', '?2', '?6')} and ${roomForPerson('?1', '?2', '?5', '?3')}
     on conflict(space_id, email, item) do update set
       ${approval ? 'role = excluded.role, ' : ''}${arrived('excluded.joined_at')}`,
  ).bind(...place, role, now(), MOST_MEMBERS)
  const approved = approval && { said: approval, ahead: capped(env, 'space_members', place, role) }
  const seated = await reseat(env, 'space_members', place, [write], approved)
  return seated.wrote ? seated : null
}
export async function putLink(
  env: Env,
  space: string,
  item: string,
  link: D1PreparedStatement,
  said: Said,
  shown?: string,
): Promise<boolean> {
  const { ahead, behind } = sharing(env, 'space_links', [space, item, 'link'], said)
  const first = [...(await widthFor(env, space, item, shown)), ...ahead]
  const done = await env.DB.batch([...first, link, ...behind])
  return !!done[first.length]?.meta.changes
}
async function widthFor(env: Env, space: string, item: string, shown?: string): Promise<D1PreparedStatement[]> {
  if (!item) return []
  await placed(env, space, item)
  return [
    env.DB.prepare(
      `update notes set shares_folder = ${widthOf('notes', '?1', '?3')} where id = ?2 and space_id = ?1`,
    ).bind(space, item, shown ?? null),
  ]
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
