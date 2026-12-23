import { type Context, Hono, type MiddlewareHandler } from 'hono'
import {
  accountAddress,
  type App,
  type Env,
  forgetEmptyGuest,
  forgetMailed,
  folderOf,
  guestIsIn,
  inFolderOf,
  inviteMessage,
  isEmail,
  isWebNote,
  machineOf,
  mailer,
  mayMail,
  NO_SUCH_NOTE,
  normaliseEmail,
  NOT_AN_EMAIL,
  type Note,
  now,
  randomToken,
  type Reached,
  readBody,
  refusedMail,
  type Scope,
  sha256,
  sharesAlone,
  sharesAloneAt,
  type Space,
  under,
  WEB_NOTE_UNSHARED,
} from '../../../sync-server/src/api'
import { byOf, keepDone } from '../activity'
import { avatarIn } from '../people/avatar'
import {
  admit,
  asShown,
  atPlace,
  dropSeat,
  MOST_IN_A_SPACE,
  MOST_MEMBERS,
  noRoom,
  PERSON,
  type Place,
  placed,
  roomForAnItem,
  roomForItem,
  roomForMember,
  roomForPerson,
  seatAt,
  seatChanged,
  type Seats,
  seatsOf,
  seatsUsed,
  startsSharing,
  takeOut,
  TOO_MANY_ITEMS,
  WAITING,
  whyFull,
  WIDTH_CHANGED,
  widthOf,
} from './seats'
import { placeText } from './seen'
import {
  atLeast,
  type Given,
  isGiven,
  manages,
  MOST_ITEMS,
  onceShared,
  ONLY_THOSE_WHO_MANAGE,
  spaceOf,
  trustAgain,
} from './space'

const SAY_WHICH_ROLE = 'say whether they may write or read'
const NOBODY_THERE = 'nobody by that address'
export const NOT_ALONE = 'only notes, notebooks, canvases and databases are shared or published on their own'
export const MOST_GUESTS = 200
export const EMAIL_LIMIT = 320
export const ID_LIMIT = 64
const INVITE_TTL = 30 * 24 * 60 * 60 * 1000
const WAITED_FOR = 30 * 24 * 60 * 60 * 1000
export async function expireRequests(env: Env, at: number): Promise<number> {
  const gone = await env.DB.prepare('delete from space_requests where created_at < ?')
    .bind(at - WAITED_FOR)
    .run()
  return gone.meta.changes
}
export type Mode = 'open' | 'approval'
function grantedRole(value: unknown, scope: Scope): { role: Given; admin: boolean } | null {
  if (value === 'admin') return scope.id ? null : { role: 'write', admin: true }
  return isGiven(value) ? { role: value, admin: false } : null
}
async function scopeOf(env: Env, spaceId: string, asked: string | undefined): Promise<Scope | null> {
  const id = (asked ?? '').slice(0, ID_LIMIT)
  if (!id) return { id: '', path: null }
  const note = await env.DB.prepare('select id, path, kind from notes where id = ? and space_id = ? and deleted = 0')
    .bind(id, spaceId)
    .first<Pick<Note, 'id' | 'path' | 'kind'>>()
  return note ? { id: note.id, path: note.path, ...(isWebNote(note) ? { web: true } : {}) } : null
}
interface Face {
  user_id: string | null
  avatar: string | null
}
interface Person extends Face {
  email: string | null
  guest: string | null
  name: string | null
  role: Given
  created_at: number
  admin?: number
  joined_at?: number | null
  is_in?: number
  seen_at?: number | null
  seen_city?: string | null
  seen_country?: string | null
}
function presentPerson(row: Person) {
  return { ...faceOf(row), email: row.email, guest: row.guest, name: row.name, role: row.role }
}
function faceOf(row: Face) {
  return { id: row.user_id, avatar: avatarIn(row.avatar) }
}
const accounts = (seats: Seats) =>
  `select m.*, null as guest, u.name, u.id as user_id, u.avatar from ${seats} m left join users u on u.email = m.email`
const PEOPLE: Record<Seats, string> = {
  space_members: accounts('space_members'),
  space_requests: accounts('space_requests'),
  guest_members: `select m.*, ${guestIsIn('m')} as is_in, g.email, g.id as guest, g.name, null as user_id, null as avatar
    from guest_members m join guests g on g.id = m.guest_id and m.declined_at is null`,
}
async function peopleOf(env: Env, seats: Seats, spaceId: string, item: string): Promise<Person[]> {
  const { results } = await env.DB.prepare(
    `${PEOPLE[seats]} where m.space_id = ?1 and m.item = ?2 order by m.created_at, m.${PERSON[seats]} limit ?3`,
  )
    .bind(spaceId, item, MOST_MEMBERS)
    .all<Person>()
  return results
}
interface Link {
  token: string
  role: Given
  mode: Mode
}
function linkOf(env: Env, spaceId: string, item: string): Promise<Link | null> {
  return env.DB.prepare('select token, role, mode from space_links where space_id = ? and item = ?')
    .bind(spaceId, item)
    .first<Link>()
}
const joinUrl = (env: Env, token: string) => `${env.APP_ORIGIN}/join/${token}`
export function personName(user: { name: string | null; email: string }): string {
  const chosen = user.name?.trim()
  if (chosen) return chosen
  return user.email.split('@')[0] ?? user.email
}
export function itemName(path: string): string {
  const file = path.slice(path.lastIndexOf('/') + 1)
  return file.replace(/\.(md|markdown|mdown|mkd)$/i, '')
}
export function ownerOf(env: Env, space: Space) {
  return env.DB.prepare('select email, name, id as user_id, avatar from users where id = ?')
    .bind(space.user_id)
    .first<Face & { email: string; name: string | null }>()
}
async function widthShown(env: Env, spaceId: string, item: string) {
  if (!item) return { subnotes: 0 }
  await placed(env, spaceId, item)
  const row = await env.DB.prepare(
    `select x.folder, (select count(*) from notes r
         join notes t on t.space_id = r.space_id and t.deleted = 0 and ${inFolderOf('r', 't')}
        where r.id = ?2 and x.folder is not null and t.id <> ?2 and ${sharesAlone('t')}) as subnotes
       from (select ${widthOf('n', '?1')} as folder from notes n where n.id = ?2 and n.space_id = ?1) x`,
  )
    .bind(spaceId, item)
    .first<{ folder: string | null; subnotes: number }>()
  return { folder: row?.folder ?? '', subnotes: row?.subnotes ?? 0 }
}
function presentMembers(space: Reached, members: readonly Person[], guests: readonly Person[]) {
  return [...members, ...guests.filter((one) => one.joined_at !== null)].map((one) => ({
    ...presentPerson(one),
    ...(one.guest ? {} : { admin: one.admin === 1 }),
    pending: one.guest ? !one.is_in : one.joined_at === null,
    ...(space.manages && {
      since: one.joined_at,
      lastSeen: one.seen_at,
      place: placeText(one.seen_city ?? null, one.seen_country ?? null),
    }),
  }))
}
async function inheritedOf(env: Env, space: Reached, item: string) {
  if (!item) return []
  const { results } = await env.DB.prepare(
    `select s.id, s.path from notes s
      where s.space_id = ?1 and s.id <> ?2 and s.deleted = 0
        and s.id in (select item from space_members where space_id = ?1 and item <> ''
                     union select item from guest_members where space_id = ?1 and item <> '' and joined_at is not null
                     union select item from space_links where space_id = ?1 and item <> '')
        and ${under('?1', 's.id', '?2')}
      order by length(${folderOf('s')}) desc, s.path limit ?3`,
  )
    .bind(space.id, item, MOST_ITEMS)
    .all<{ id: string; path: string }>()
  return await Promise.all(
    results.map(async (via) => {
      const [members, guests, link] = await Promise.all([
        peopleOf(env, 'space_members', space.id, via.id),
        peopleOf(env, 'guest_members', space.id, via.id),
        linkOf(env, space.id, via.id),
      ])
      return {
        via,
        members: presentMembers(space, members, guests),
        link: link && { role: link.role, mode: link.mode },
      }
    }),
  )
}
type Shared = Context<App>
async function sheet(context: Shared) {
  const { env } = context
  const space = spaceOf(context)
  const { id: item, path } = context.get('scope')
  const [members, requests, guests, link, owner, used, width, inherited] = await Promise.all([
    peopleOf(env, 'space_members', space.id, item),
    space.manages ? peopleOf(env, 'space_requests', space.id, item) : [],
    peopleOf(env, 'guest_members', space.id, item),
    space.manages ? linkOf(env, space.id, item) : null,
    ownerOf(env, space),
    item ? null : seatsUsed(env, space.id),
    widthShown(env, space.id, item),
    inheritedOf(env, space, item),
  ])
  const waiting = space.manages ? guests.filter((one) => one.joined_at === null) : []
  return context.json({
    owner: {
      email: owner?.email ?? '',
      name: owner?.name ?? null,
      ...faceOf(owner ?? { user_id: space.user_id, avatar: null }),
    },
    item: path === null ? null : { id: item, path },
    members: presentMembers(space, members, guests),
    requests: [...requests, ...waiting].map((one) => ({ ...presentPerson(one), at: one.created_at })),
    link: link && { url: joinUrl(env, link.token), role: link.role, mode: link.mode },
    seats: used === null ? null : { used, most: MOST_IN_A_SPACE },
    ...width,
    inherited,
  })
}
async function told(context: Shared, kind: 'shared' | 'unshared', to: string, role?: Given): Promise<void> {
  const note = context.get('scope').id
  if (!note) return
  const detail = role ? { to, role } : { to }
  await keepDone(context.env, [{ space: spaceOf(context).id, note, kind, by: byOf(context.get('who')), detail }])
}
async function guestName(env: Env, guest: string): Promise<string> {
  const row = await env.DB.prepare('select name from guests where id = ?').bind(guest).first<{ name: string }>()
  return row?.name ?? 'a guest'
}
function about(granting = false, opening = false): MiddlewareHandler<App> {
  return async (context, next) => {
    const scope = await scopeOf(context.env, spaceOf(context).id, context.req.query('item'))
    if (!scope) return context.json({ error: NO_SUCH_NOTE }, 404)
    if (granting && scope.web) return context.json({ error: WEB_NOTE_UNSHARED }, 400)
    if (opening && scope.path !== null && !sharesAloneAt(scope.path)) return context.json({ error: NOT_ALONE }, 422)
    context.set('scope', scope)
    await next()
  }
}
const placeOf = (context: Shared, person: string): Place => [spaceOf(context).id, context.get('scope').id, person]
const addressed = (context: Shared) => placeOf(context, normaliseEmail(context.req.param('email') ?? ''))
const guested = (context: Shared) => placeOf(context, (context.req.param('guest') ?? '').slice(0, ID_LIMIT))
export const share = new Hono<App>()
share.get('/:id/share', atLeast('read'), about(), async (context) =>
  context.get('scope').id && !spaceOf(context).manages
    ? context.json({ error: ONLY_THOSE_WHO_MANAGE }, 403)
    : await sheet(context),
)
share.post('/:id/share/invite', manages(), about(true, true), async (context) => {
  const { env } = context
  const space = spaceOf(context)
  const scope = context.get('scope')
  const caller = context.get('user')
  const body = await readBody(context)
  const given = body.text('email', EMAIL_LIMIT)
  const asked = body.text('role', 16)
  const shown = body.text('folder', ID_LIMIT)
  if (body.problem) return context.json({ error: body.problem }, 400)
  const email = await accountAddress(env, normaliseEmail(given ?? ''))
  const granted = grantedRole(asked, scope)
  if (!isEmail(email)) return context.json({ error: NOT_AN_EMAIL }, 400)
  if (!granted) return context.json({ error: SAY_WHICH_ROLE }, 400)
  const { role } = granted
  const owner = await ownerOf(env, space)
  if (email === caller.email || email === owner?.email) {
    return context.json({ error: scope.id ? 'this note is already yours' : 'this space is already yours' }, 409)
  }
  const place = placeOf(context, email)
  const full = await noRoom(env, place)
  if (full) return context.json({ error: full }, 409)
  const may = await mayMail(env, email, machineOf(context.req))
  if (may.refusal) return refusedMail(context, may.refusal)
  const before = await seatAt(env, 'space_members', place)
  const token = randomToken()
  const invite = env.DB.prepare(
    `insert into space_members (space_id, item, email, role, admin, invite_hash, expires_at, created_at)
     select ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
      where ${roomForMember('?1', '?3', '?2', '?9')} and ${roomForItem('?1', '?2', '?10')}
        and ${roomForPerson('?1', '?2', '?8', '?3')} and ${asShown('?2', '?11')}
     on conflict(space_id, email, item) do update set
       role = excluded.role,
       admin = excluded.admin,
       invite_hash = coalesce(excluded.invite_hash, space_members.invite_hash),
       expires_at = excluded.expires_at`,
  ).bind(
    ...place,
    role,
    granted.admin ? 1 : 0,
    may.ok ? await sha256(token) : null,
    now() + INVITE_TTL,
    now(),
    MOST_MEMBERS,
    MOST_ITEMS,
    shown ?? null,
  )
  const [invited] = await startsSharing(env, space.id, scope.id, [invite], shown)
  if (!invited?.meta.changes) return context.json({ error: (await noRoom(env, place)) ?? WIDTH_CHANGED }, 409)
  await onceShared(env, space.id, scope.id)
  await dropSeat(env, 'space_requests', place)
  if (before?.role !== role) await told(context, 'shared', email, role)
  if (before) await seatChanged(env, 'space_members', place, role)
  if (may.ok) {
    const message = inviteMessage({
      space: space.name,
      item: scope.path === null ? null : itemName(scope.path),
      from: personName(caller),
      role,
      link: joinUrl(env, token),
    })
    if (!(await mailer(env).send(email, message.subject, message))) await forgetMailed(env, email)
  }
  return await sheet(context)
})
share.patch('/:id/share/members/:email', manages(), about(true), async (context) => {
  const body = await readBody(context)
  const granted = grantedRole(body.text('role', 16), context.get('scope'))
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!granted) return context.json({ error: SAY_WHICH_ROLE }, 400)
  const place = addressed(context)
  const held = await seatAt(context.env, 'space_members', place)
  if (!held) return context.json({ error: NOBODY_THERE }, 404)
  await context.env.DB.prepare(`update space_members set role = ?4, admin = ?5 where ${atPlace('space_members')}`)
    .bind(...place, granted.role, granted.admin ? 1 : 0)
    .run()
  await seatChanged(context.env, 'space_members', place, granted.role)
  return await sheet(context)
})
share.delete('/:id/share/members/:email', manages(), about(), async (context) => {
  const place = addressed(context)
  if (await takeOut(context.env, 'space_members', place)) await told(context, 'unshared', place[2])
  return await sheet(context)
})
share.post('/:id/share/trust', atLeast('owner'), async (context) => {
  await trustAgain(context.env, spaceOf(context).id)
  return context.json({ ok: true })
})
share.delete('/:id/share/me', atLeast('read'), async (context) => {
  const space = spaceOf(context)
  if (space.role === 'owner') return context.json({ error: 'this space is yours' }, 409)
  const [seats, me] = seatsOf(context.get('who'))
  await takeOut(context.env, seats, [space.id, '', me])
  return context.json({ ok: true })
})
share.put('/:id/share/link', manages(), about(true, true), async (context) => {
  const { env } = context
  const space = spaceOf(context)
  const scope = context.get('scope')
  const body = await readBody(context)
  const role = body.text('role', 16)
  const mode = body.text('mode', 16)
  const shown = body.text('folder', ID_LIMIT)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!isGiven(role)) return context.json({ error: 'say whether the link may write or read' }, 400)
  if (mode !== 'open' && mode !== 'approval') return context.json({ error: 'say whether the link asks first' }, 400)
  if (!(await roomForAnItem(env, space.id, scope.id))) return context.json({ error: TOO_MANY_ITEMS }, 409)
  const held = await linkOf(env, space.id, scope.id)
  const link = env.DB.prepare(
    `insert into space_links (space_id, item, token, role, mode, created_at)
     select ?1, ?2, ?3, ?4, ?5, ?6 where ${roomForItem('?1', '?2', '?7')} and ${asShown('?2', '?8')}
     on conflict(space_id, item) do update set
       token = case when space_links.mode = 'open' and excluded.mode <> 'open' then excluded.token else space_links.token end,
       role = excluded.role,
       mode = excluded.mode`,
  ).bind(space.id, scope.id, randomToken(), role, mode, now(), MOST_ITEMS, shown ?? null)
  const [linked] = await startsSharing(env, space.id, scope.id, [link], shown)
  if (!linked?.meta.changes) {
    const room = await roomForAnItem(env, space.id, scope.id)
    return context.json({ error: room ? WIDTH_CHANGED : TOO_MANY_ITEMS }, 409)
  }
  const opened = held?.mode === 'open'
  if (mode === 'open' && (!opened || held.role !== role)) await told(context, 'shared', 'link', role)
  if (mode !== 'open' && opened) await told(context, 'unshared', 'link')
  return await sheet(context)
})
share.delete('/:id/share/link', manages(), about(), async (context) => {
  const { env } = context
  const link = [spaceOf(context).id, context.get('scope').id] as const
  const opened = (await linkOf(env, ...link))?.mode === 'open'
  const waiting = await env.DB.prepare(
    `select guest_id from guest_members where space_id = ? and item = ? and ${WAITING}`,
  )
    .bind(...link)
    .all<{ guest_id: string }>()
  await env.DB.batch(
    [
      'delete from space_links where space_id = ? and item = ?',
      'delete from space_requests where space_id = ? and item = ?',
      `delete from guest_members where space_id = ? and item = ? and ${WAITING}`,
    ].map((sql) => env.DB.prepare(sql).bind(...link)),
  )
  for (const { guest_id } of waiting.results) await forgetEmptyGuest(env, guest_id)
  if (opened) await told(context, 'unshared', 'link')
  return await sheet(context)
})
share.post('/:id/share/requests/:email', manages(), about(true), async (context) => {
  const { env } = context
  const place = addressed(context)
  const waiting = await seatAt(env, 'space_requests', place)
  if (!waiting) return context.json({ error: NOBODY_THERE }, 404)
  const before = await seatAt(env, 'space_members', place)
  if (!(await admit(env, place, waiting.role, true))) return context.json({ error: await whyFull(env, place) }, 409)
  await dropSeat(env, 'space_requests', place)
  if (before?.role !== waiting.role) await told(context, 'shared', place[2], waiting.role)
  await seatChanged(env, 'space_members', place, waiting.role)
  return await sheet(context)
})
share.delete('/:id/share/requests/:email', manages(), about(), async (context) => {
  await dropSeat(context.env, 'space_requests', addressed(context))
  return await sheet(context)
})
share.post('/:id/share/guests/:guest', manages(), about(true), async (context) => {
  const { env } = context
  const place = guested(context)
  const joins = env.DB.prepare(
    `update guest_members set joined_at = ?4
      where ${atPlace('guest_members')} and ${WAITING}
        and (select count(*) from guest_members
              where space_id = ?1 and item = ?2 and joined_at is not null) < ?5
        and ${roomForPerson('?1', '?2', '?4')}`,
  ).bind(...place, now(), MOST_GUESTS)
  const [admitted] = await startsSharing(env, place[0], place[1], [joins])
  const seat = await seatAt(env, 'guest_members', place)
  if (!admitted?.meta.changes) {
    const waits = seat?.joined_at === null && seat.declined_at === null
    return waits
      ? context.json({ error: await whyFull(env, place) }, 409)
      : context.json({ error: 'nobody is waiting by that name' }, 404)
  }
  await onceShared(env, place[0], place[1])
  await told(context, 'shared', await guestName(env, place[2]), seat?.role)
  if (seat) await seatChanged(env, 'guest_members', place, seat.role)
  return await sheet(context)
})
share.patch('/:id/share/guests/:guest', manages(), about(true), async (context) => {
  const body = await readBody(context)
  const role = body.text('role', 16)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!isGiven(role)) return context.json({ error: SAY_WHICH_ROLE }, 400)
  const place = guested(context)
  const held = await seatAt(context.env, 'guest_members', place)
  if (!held) return context.json({ error: 'nobody by that name' }, 404)
  await context.env.DB.prepare(`update guest_members set role = ?4 where ${atPlace('guest_members')}`)
    .bind(...place, role)
    .run()
  await seatChanged(context.env, 'guest_members', place, role)
  return await sheet(context)
})
share.delete('/:id/share/guests/:guest', manages(), about(), async (context) => {
  const { env } = context
  const place = guested(context)
  const held = await seatAt(env, 'guest_members', place)
  if (held?.joined_at === null) {
    const { meta } = await env.DB.prepare(
      `update guest_members set declined_at = ?4 where ${atPlace('guest_members')} and joined_at is null`,
    )
      .bind(...place, now())
      .run()
    if (meta.changes) return await sheet(context)
  }
  const name = await guestName(env, place[2])
  await takeOut(env, 'guest_members', place)
  if (held?.joined_at) await told(context, 'unshared', name)
  return await sheet(context)
})
