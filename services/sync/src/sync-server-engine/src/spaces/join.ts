import { addressed } from '@orden/markdown/note-name'
import { Hono, type Context } from 'hono'
import {
  type App,
  arrived,
  claimGuest,
  cleanPersonName,
  type Env,
  type Guest,
  guestForToken,
  hooks,
  isEmail,
  type Letter,
  machineOf,
  mayMail,
  NAME_LIMIT,
  newGuest,
  normaliseEmail,
  now,
  objectBody,
  presentGuest,
  readBody,
  refusedMail,
  requestMessage,
  seatFor,
  seatsGone,
  sendLetter,
  sha256,
  type Space,
  type User,
  type Whoever,
  webNoteIn,
  within,
  withLetter,
} from '../../../sync-server/src/api'
import {
  admit,
  amend,
  atPlace,
  dropRequest,
  MOST_MEMBERS,
  NO_SEAT_LEFT,
  noRoom,
  type Place,
  reseat,
  roomForPerson,
  seatAt,
  seatGiving,
  WAITING,
  whyFull,
} from './seats'
import { EMAIL_LIMIT, itemName, type Mode, MOST_GUESTS, ownerOf, personName } from './share'
import { presentItem } from './shared'
import { type Given, presentSpace } from './space'

const EXPIRED = 'that link has expired'
const SIGN_IN_FIRST = 'sign in to join this space'
const NO_LONGER_WAITING = 'that request has run out'
const FOR_ANOTHER = 'that invitation was sent to another address'
const DEVICE_LIMIT = 24
const GUESTS_A_MINUTE = 20
const MOST_WAITING = MOST_MEMBERS
interface Landing {
  space: Space
  role: Given
  item: string
  path: string | null
}
type Link = Landing & { kind: 'link'; mode: Mode }
type Invite = Landing & { kind: 'invite'; email: string; hash: string }
type Leads = Link | Invite
type Reply = Context<App>
function landing<T>(env: Env, table: 'space_links' | 'space_members', columns: string, key: string, token: string) {
  return env.DB.prepare(
    `select ${columns}, g.role, g.item, n.path, sp.* from ${table} g
       join spaces sp on sp.id = g.space_id
       left join notes n on n.id = g.item and n.deleted = 0 and not ${webNoteIn('n')}
      where g.${key} = ? and sp.deleted = 0 and (g.item = '' or n.id is not null)`,
  )
    .bind(token)
    .first<Space & Omit<Landing, 'space'> & T>()
}
async function tokenLeadsTo(env: Env, token: string): Promise<Leads | null> {
  if (!token || token.length > 128) return null
  const link = await landing<{ mode: Mode }>(env, 'space_links', 'g.mode', 'token', token)
  if (link) return { kind: 'link', space: link, role: link.role, mode: link.mode, item: link.item, path: link.path }
  const hash = await sha256(token)
  const invite = await landing<{ email: string; expires_at: number | null }>(
    env,
    'space_members',
    'g.email, g.expires_at',
    'invite_hash',
    hash,
  )
  if (!invite || (invite.expires_at !== null && invite.expires_at < now())) return null
  const { role, email, item, path } = invite
  return { kind: 'invite', space: invite, role, email, hash, item, path }
}
async function landedOn(env: Env, who: Whoever, { space, item, path, role: offered }: Leads, role: Given | 'owner') {
  if (!item || path === null) return { space: await presentSpace(env, who, space, role, true) }
  const owner = await ownerOf(env, space)
  const width = env.DB.prepare('select shares_folder = folder_id as folder from notes where id = ?').bind(item)
  return {
    item: presentItem({
      id: item,
      path,
      updated_at: now(),
      role: role === 'owner' ? offered : role,
      folder: (await width.first<{ folder: number | null }>())?.folder ?? null,
      space_id: space.id,
      space_name: space.name,
      vault: space.vault ?? null,
      owner_name: owner?.name ?? null,
      owner_email: owner?.email ?? '',
    }),
  }
}
const needsAccount = (found: Leads): boolean => found.kind === 'link' && !found.item
const placeOf = (found: Leads, person: string): Place => [found.space.id, found.item, person]
async function takeInvitation(env: Env, found: Invite): Promise<Given | null> {
  const { wrote, after } = await amend(
    env,
    'space_members',
    placeOf(found, found.email),
    `${arrived('?4')}, invite_hash = null, expires_at = null`,
    [now(), found.hash],
    `invite_hash = ?5 and (expires_at is null or expires_at >= ?4)
     and exists (select 1 from spaces where id = space_members.space_id and deleted = 0)`,
  )
  return wrote && after ? after.role : null
}
const waitingIn = `((select count(*) from space_requests where space_id = ?1 and item = ?2)
  + (select count(*) from guest_members where space_id = ?1 and item = ?2 and ${WAITING}))`
async function roomForAGuest(env: Env, found: Leads): Promise<boolean> {
  const held = await env.DB.prepare(
    `select count(joined_at) as held, count(case when created_at > ?3 then 1 end) as lately
       from guest_members where space_id = ?1 and item = ?2`,
  )
    .bind(found.space.id, found.item, now() - 60_000)
    .first<{ held: number; lately: number }>()
  return (held?.held ?? 0) < MOST_GUESTS && (held?.lately ?? 0) < GUESTS_A_MINUTE
}
async function roomToWait(env: Env, found: Leads): Promise<boolean> {
  const held = await env.DB.prepare(`select ${waitingIn} as waiting`)
    .bind(found.space.id, found.item)
    .first<{ waiting: number }>()
  return (held?.waiting ?? 0) < MOST_WAITING
}
function tooManyWaiting(context: Reply) {
  return context.json({ error: 'that many people are already waiting to be let in' }, 429)
}
function linkIsBusy(context: Reply) {
  return context.json({ error: 'that link is busy, try again in a minute' }, 429)
}
async function noSeat(context: Reply, place: Place) {
  return (await noRoom(context.env, place)) === NO_SEAT_LEFT
    ? context.json({ error: NO_SEAT_LEFT }, 409)
    : linkIsBusy(context)
}
async function writeGuestMember(
  env: Env,
  place: Place,
  role: Given,
  waiting: boolean,
  letter: Letter | null,
  arrives: readonly D1PreparedStatement[] = [],
): Promise<boolean> {
  const inside = '(select count(*) from guest_members where space_id = ?1 and item = ?2 and joined_at is not null)'
  const seat = env.DB.prepare(
    `insert into guest_members (space_id, item, guest_id, role, joined_at, created_at)
     select ?1, ?2, ?3, ?4, ?5, ?6
      where ${waiting ? `${waitingIn} < ?7` : `${inside} < ?7 and ${roomForPerson('?1', '?2', '?6')}`}
     on conflict(space_id, guest_id, item) do nothing`,
  ).bind(...place, role, waiting ? null : now(), now(), waiting ? MOST_WAITING : MOST_GUESTS)
  const nobody = env.DB.prepare(
    'delete from guests where id = ?1 and not exists (select 1 from guest_members where guest_id = ?1)',
  ).bind(place[2])
  const writes = [...withLetter(env, seat, letter), nobody]
  if (!waiting) return !!(await reseat(env, 'guest_members', place, writes, { ahead: arrives })).after
  const done = await env.DB.batch([...arrives, ...writes])
  if (!done[arrives.length]?.meta.changes && !(await seatAt(env, 'guest_members', place))) return false
  await sendLetter(env, letter)
  return true
}
async function letterToTheOwner(
  context: Reply,
  found: Leads,
  place: Place,
  who: { name: string | null; email: string | null },
): Promise<Letter | null> {
  const { env } = context
  const owner = await ownerOf(env, found.space)
  if (!owner) return null
  if (!(await within(env, 'waiting', found.space.id))) return null
  if (!(await mayMail(env, owner.email, machineOf(context.req))).ok) return null
  const named = found.path === null ? found.space.name : itemName(found.path)
  return {
    key: `request/${place.join('/')}`,
    to: owner.email,
    message: requestMessage({ space: named, who: addressed(who), link: env.APP_ORIGIN }),
    about: ['request', JSON.stringify(place)],
  }
}
export const join = new Hono<App>()
join.get('/:token', async (context) => {
  const found = await tokenLeadsTo(context.env, context.req.param('token'))
  if (!found) return context.json({ error: EXPIRED }, 404)
  const said = { kind: found.kind, space: found.space.name }
  if (needsAccount(found)) {
    return context.json({ ...said, note: null, role: null, email: null, asks: false, from: null, signIn: true })
  }
  const owner = await ownerOf(context.env, found.space)
  return context.json({
    ...said,
    note: found.path === null ? null : itemName(found.path),
    role: found.role,
    email: found.kind === 'invite' ? found.email : null,
    asks: found.kind === 'link' && found.mode === 'approval',
    from: owner && personName(owner),
  })
})
join.post('/:token', async (context) => {
  const who = await hooks().accounts.whoever(context.env, context.req.header('authorization'))
  const found = await tokenLeadsTo(context.env, context.req.param('token'))
  if (!found) return context.json({ error: EXPIRED }, 404)
  context.set('changed', found.space.id)
  if (who?.kind === 'user') return await asAnAccount(context, found, who.user)
  if (found.kind === 'invite') {
    if (who && who.guest.email !== found.email) return context.json({ error: FOR_ANOTHER }, 403)
    return await redeemInvitation(context, found)
  }
  if (needsAccount(found)) return context.json({ error: SIGN_IN_FIRST, signIn: true }, 403)
  if (who) return await asAGuest(context, found, who.guest)
  return await asNobody(context, found)
})
join.delete('/:token', async (context) => {
  const who = await hooks().accounts.whoever(context.env, context.req.header('authorization'))
  if (!who) return context.json({ error: 'sign in first' }, 401)
  const found = await tokenLeadsTo(context.env, context.req.param('token'))
  if (!found) return context.json({ error: EXPIRED }, 404)
  context.set('changed', found.space.id)
  if (who.kind === 'user') {
    await dropRequest(context.env, placeOf(found, who.user.email))
  } else {
    const waiting = `${atPlace('guest_members')} and ${WAITING}`
    await context.env.DB.batch(seatsGone(context.env, waiting, ...placeOf(found, who.guest.id)))
  }
  return context.json({ ok: true })
})
async function redeemInvitation(context: Reply, found: Invite) {
  const sent = await hooks().accounts.sendCode(context.env, found.email, machineOf(context.req))
  if ('error' in sent) return refusedMail(context, sent)
  return context.json({ code: true, email: found.email, resendIn: sent.resendIn })
}
async function asAnAccount(context: Reply, found: Leads, user: User) {
  const { env } = context
  const landed = async (role: Given | 'owner') => context.json(await landedOn(env, { kind: 'user', user }, found, role))
  const asked = await objectBody(context)
  const guest = typeof asked?.guest === 'string' ? await guestForToken(env, asked.guest) : null
  if (guest) await claimGuest(env, guest.id, user)
  if (found.space.user_id === user.id) return await landed('owner')
  if (found.kind === 'invite') {
    if (found.email !== user.email) return context.json({ error: FOR_ANOTHER }, 403)
    const role = await takeInvitation(env, found)
    return role ? await landed(role) : context.json({ error: EXPIRED }, 404)
  }
  const place = placeOf(found, user.email)
  if (found.mode === 'open') {
    const seated = await admit(env, place, found.role)
    if (!seated) return context.json({ error: await whyFull(env, place) }, 409)
    return await landed(seated.after?.role ?? found.role)
  }
  const letIn = async () => {
    const seat = await seatGiving(env, place, found.role)
    if (!seat) return null
    await amend(env, 'space_members', [found.space.id, seat.item, user.email], arrived('?4'), [now()])
    return await landed(seat.role)
  }
  const already = await letIn()
  if (already) return already
  if (asked?.again === true && !(await seatAt(env, 'space_requests', place))) {
    return context.json({ error: NO_LONGER_WAITING }, 410)
  }
  if (!(await roomToWait(env, found))) return tooManyWaiting(context)
  const request = env.DB.prepare(
    `insert into space_requests (space_id, item, email, role, created_at)
     select ?1, ?2, ?3, ?4, ?5 where ${waitingIn} < ?6 and not exists (select 1 ${seatFor('?1', '?2', '?3', '?4')})
     on conflict(space_id, email, item) do update set created_at = created_at`,
  ).bind(...place, found.role, now(), MOST_WAITING)
  const letter = await letterToTheOwner(context, found, place, user)
  const [waits] = await env.DB.batch(withLetter(env, request, letter))
  if (!waits?.meta.changes) return (await letIn()) ?? tooManyWaiting(context)
  await sendLetter(env, letter)
  const owner = await ownerOf(env, found.space)
  return context.json({ waiting: true, from: owner && personName(owner) })
}
async function asAGuest(context: Reply, found: Link, guest: Guest) {
  const { env } = context
  const place = placeOf(found, guest.id)
  const said = presentGuest(guest)
  const standing = await seatAt(env, 'guest_members', place)
  if (standing?.joined_at)
    return context.json({ guest: said, ...(await landedOn(env, { kind: 'guest', guest }, found, standing.role)) })
  if (standing) return context.json({ guest: said, [standing.declined_at ? 'declined' : 'waiting']: true })
  if ((await objectBody(context))?.again === true) return context.json({ error: NO_LONGER_WAITING }, 410)
  if (!(await roomForAGuest(env, found))) return linkIsBusy(context)
  const asks = found.mode === 'approval'
  if (asks && !(await roomToWait(env, found))) return tooManyWaiting(context)
  const letter = asks ? await letterToTheOwner(context, found, place, guest) : null
  if (!(await writeGuestMember(env, place, found.role, asks, letter))) {
    return asks ? tooManyWaiting(context) : await noSeat(context, place)
  }
  if (!asks) return context.json({ guest: said, ...(await landedOn(env, { kind: 'guest', guest }, found, found.role)) })
  return context.json({ guest: said, waiting: true })
}
async function asNobody(context: Reply, found: Link) {
  const { env } = context
  const body = await readBody(context)
  if (body.flag('again')) return context.json({ error: NO_LONGER_WAITING }, 410)
  if (!(await roomForAGuest(env, found))) return linkIsBusy(context)
  const device = body.text('device', DEVICE_LIMIT) ?? null
  const said = body.text('name', NAME_LIMIT * 8)
  const address = body.text('email', EMAIL_LIMIT)
  const asks = found.mode === 'approval'
  let named: string | null = null
  let email: string | null = null
  if (asks) {
    if (body.problem) return context.json({ error: body.problem }, 400)
    const gave = normaliseEmail(address ?? '')
    if (isEmail(gave)) email = gave
    named = cleanPersonName(said ?? '').slice(0, NAME_LIMIT) || email
    if (!named) return context.json({ error: 'say who you are' }, 400)
    if (!(await roomToWait(env, found))) return tooManyWaiting(context)
  }
  const { guest, token, arrives } = await newGuest(env, device, named, email)
  const place = placeOf(found, guest.id)
  const letter = asks ? await letterToTheOwner(context, found, place, guest) : null
  if (!(await writeGuestMember(env, place, found.role, asks, letter, arrives))) {
    return asks ? tooManyWaiting(context) : await noSeat(context, place)
  }
  const made = { token, guest: presentGuest(guest) }
  if (!asks) return context.json({ ...made, ...(await landedOn(env, { kind: 'guest', guest }, found, found.role)) })
  return context.json({ ...made, waiting: true })
}
