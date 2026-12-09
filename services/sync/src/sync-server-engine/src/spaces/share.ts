import { type Context, Hono, type MiddlewareHandler } from 'hono'
import { holderOf, isBaseTarget, isCanvasTarget, isChatTarget, isPagesTarget, isPdfTarget } from '@orden/markdown/links'
import {
  accountAddress,
  arrived,
  type Env,
  forgetEmptyGuest,
  forgetMailed,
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
  readBody,
  refusedMail,
  type Scope,
  sha256,
  type Space,
  SPACE_IS_FULL,
  type Reached,
  type Variables,
  WEB_NOTE_UNSHARED,
  webNoteIn,
  folderOfNote,
  inFolderOf,
  keptFrom,
  programShut,
  under,
  whoIs,
} from '../../../sync-server/src/api'
import { kindOfName } from '@orden/sync-core'
import { byOf, keepDone } from '../activity'
import { reachedNote } from '../notes'
import { avatarIn } from '../people/avatar'
import { isChatPointer } from '../rooms/kind'
import { roomsRevoked } from '../rooms'
import { readArranged } from './arranged'
import { looksOf } from './tree-looks'
import { placeText } from './seen'
import {
  atLeast,
  isGiven,
  manages,
  MOST_ITEMS,
  ONLY_THOSE_WHO_MANAGE,
  onceShared,
  spaceOf,
  trustAgain,
  type Given,
} from './space'

const SAY_WHICH_ROLE = 'say whether they may write or read'
export const NOT_ALONE = 'only notes, notebooks, canvases and databases are shared or published on their own'
export function sharesAlone(path: string): boolean {
  return /\.(md|markdown|mdown|mkd)$/i.test(path) || isPagesTarget(path) || isCanvasTarget(path) || isBaseTarget(path)
}
export const MOST_MEMBERS = 200
export function roomForMember(space: string, email: string, item: string, most: string): string {
  return `((select count(*) from space_members where space_id = ${space} and item = ${item}) < ${most}
          or exists (select 1 from space_members
                      where space_id = ${space} and email = ${email} and item = ${item}))`
}
export const MOST_IN_A_SPACE = 10
export const NO_SEAT_LEFT = `a shared space holds at most ${MOST_IN_A_SPACE} people, the owner included`
function seatedMember(at: string): string {
  return `item = '' and (joined_at is not null or expires_at is null or expires_at >= ${at})`
}
function seatsIn(space: string, at: string): string {
  return `(1 + (select count(*) from space_members where space_id = ${space} and ${seatedMember(at)})
            + (select count(*) from guest_members
                where space_id = ${space} and item = '' and joined_at is not null and declined_at is null))`
}
export function roomForPerson(space: string, item: string, at: string, email?: string): string {
  const seated = email
    ? ` or exists (select 1 from space_members where space_id = ${space} and email = ${email} and ${seatedMember(at)})`
    : ''
  return `(${item} <> '' or ${seatsIn(space, at)} < ${MOST_IN_A_SPACE}${seated})`
}
export async function seatsUsed(env: Env, spaceId: string): Promise<number> {
  const row = await env.DB.prepare(`select ${seatsIn('?1', '?2')} as used`)
    .bind(spaceId, now())
    .first<{ used: number }>()
  return row?.used ?? 1
}
export async function roomForASeat(env: Env, spaceId: string, item: string): Promise<boolean> {
  return item !== '' || (await seatsUsed(env, spaceId)) < MOST_IN_A_SPACE
}
export const MOST_GUESTS = 200
export const EMAIL_LIMIT = 320
const ID_LIMIT = 64
const INVITE_TTL = 30 * 24 * 60 * 60 * 1000
const WAITED_FOR = 30 * 24 * 60 * 60 * 1000
export async function expireRequests(env: Env, at: number): Promise<number> {
  const gone = await env.DB.prepare('delete from space_requests where created_at < ?')
    .bind(at - WAITED_FOR)
    .run()
  return gone.meta.changes
}
type Mode = 'open' | 'approval'
function isMode(value: unknown): value is Mode {
  return value === 'open' || value === 'approval'
}
function givenRole(value: unknown): Given | null {
  return isGiven(value) ? value : null
}
interface Granted {
  role: Given
  admin: boolean
}
function grantedRole(value: unknown, scope: Scope): Granted | null {
  if (value === 'admin') return scope.id ? null : { role: 'write', admin: true }
  return isGiven(value) ? { role: value, admin: false } : null
}
const WHOLE_SPACE: Scope = { id: '', path: null }
async function scopeOf(env: Env, spaceId: string, asked: string | undefined): Promise<Scope | null> {
  const id = (asked ?? '').slice(0, ID_LIMIT)
  if (!id) return WHOLE_SPACE
  const note = await env.DB.prepare('select id, path, kind from notes where id = ? and space_id = ? and deleted = 0')
    .bind(id, spaceId)
    .first<Pick<Note, 'id' | 'path' | 'kind'>>()
  return note ? { id: note.id, path: note.path, ...(isWebNote(note) ? { web: true } : {}) } : null
}
async function itemsShared(env: Env, spaceId: string): Promise<Set<string>> {
  const { results } = await env.DB.prepare(
    `select item from space_members where space_id = ?1 and item <> ''
      union select item from space_links where space_id = ?1 and item <> '' and mode = 'open'
      union select item from guest_members where space_id = ?1 and item <> ''
      limit ?2`,
  )
    .bind(spaceId, MOST_ITEMS + 1)
    .all<{ item: string }>()
  return new Set(results.map((row) => row.item))
}
export async function roomForAnItem(env: Env, spaceId: string, item: string): Promise<boolean> {
  if (!item) return true
  const held = await itemsShared(env, spaceId)
  return held.has(item) || held.size < MOST_ITEMS
}
export function roomForItem(space: string, item: string, most: string): string {
  return `(${item} = ''
          or exists (select 1 from space_members where space_id = ${space} and item = ${item})
          or exists (select 1 from space_links where space_id = ${space} and item = ${item} and mode = 'open')
          or exists (select 1 from guest_members where space_id = ${space} and item = ${item})
          or (select count(*) from (
                select item from space_members where space_id = ${space} and item <> ''
                union select item from space_links where space_id = ${space} and item <> '' and mode = 'open'
                union select item from guest_members where space_id = ${space} and item <> ''
              )) < ${most})`
}
export const TOO_MANY_ITEMS = 'that is as many notes as one space shares on their own'
interface FaceColumns {
  user_id: string | null
  avatar: string | null
}
interface Seen {
  seen_at: number | null
  seen_city: string | null
  seen_country: string | null
}
interface MemberRow extends FaceColumns, Seen {
  email: string
  role: Given
  admin: number
  joined_at: number | null
  name: string | null
}
interface RequestRow extends FaceColumns {
  email: string
  role: Given
  created_at: number
  name: string | null
}
const FACE = 'u.id as user_id, u.avatar'
function faceOf(row: FaceColumns) {
  return { id: row.user_id, avatar: avatarIn(row.avatar) }
}
interface LinkRow {
  space_id: string
  item: string
  token: string
  role: Given
  mode: Mode
  created_at: number
}
interface GuestRow extends Seen {
  guest_id: string
  name: string
  email: string | null
  role: Given
  joined_at: number | null
  declined_at: number | null
  created_at: number
}
function joinUrl(env: Env, token: string): string {
  return `${env.APP_ORIGIN}/join/${token}`
}
export function personName(user: { name: string | null; email: string }): string {
  const chosen = user.name?.trim()
  if (chosen) return chosen
  return user.email.split('@')[0] ?? user.email
}
export function itemName(path: string): string {
  const file = path.slice(path.lastIndexOf('/') + 1)
  return file.replace(/\.(md|markdown|mdown|mkd)$/i, '')
}
async function accountAt(env: Env, email: string): Promise<string | null> {
  const row = await env.DB.prepare('select id from users where email = ?').bind(email).first<{ id: string }>()
  return row?.id ?? null
}
async function membersOf(env: Env, spaceId: string, item: string): Promise<MemberRow[]> {
  const { results } = await env.DB.prepare(
    `select m.email, m.role, m.admin, m.joined_at, m.seen_at, m.seen_city, m.seen_country, u.name, ${FACE}
       from space_members m
       left join users u on u.email = m.email
      where m.space_id = ? and m.item = ?
      order by m.created_at, m.email limit ?`,
  )
    .bind(spaceId, item, MOST_MEMBERS)
    .all<MemberRow>()
  return results
}
async function requestsOf(env: Env, spaceId: string, item: string): Promise<RequestRow[]> {
  const { results } = await env.DB.prepare(
    `select r.email, r.role, r.created_at, u.name, ${FACE}
       from space_requests r
       left join users u on u.email = r.email
      where r.space_id = ? and r.item = ?
      order by r.created_at, r.email limit ?`,
  )
    .bind(spaceId, item, MOST_MEMBERS)
    .all<RequestRow>()
  return results
}
async function guestsOf(env: Env, spaceId: string, item: string): Promise<GuestRow[]> {
  const { results } = await env.DB.prepare(
    `select g.id as guest_id, g.name, g.email, m.role, m.joined_at, m.declined_at, m.created_at,
            m.seen_at, m.seen_city, m.seen_country
       from guest_members m join guests g on g.id = m.guest_id
      where m.space_id = ? and m.item = ? and m.declined_at is null
      order by m.created_at, g.id limit ?`,
  )
    .bind(spaceId, item, MOST_MEMBERS)
    .all<GuestRow>()
  return results
}
async function linkOf(env: Env, spaceId: string, item: string): Promise<LinkRow | null> {
  const row = await env.DB.prepare('select * from space_links where space_id = ? and item = ?')
    .bind(spaceId, item)
    .first<LinkRow>()
  return row ?? null
}
function whenAndWhere(row: Seen & { joined_at: number | null }, manages: boolean) {
  if (!manages) return {}
  return { since: row.joined_at, lastSeen: row.seen_at, place: placeText(row.seen_city, row.seen_country) }
}
function presentMember(member: MemberRow, manages: boolean) {
  return {
    ...faceOf(member),
    email: member.email,
    guest: null,
    name: member.name,
    role: member.role,
    admin: member.admin === 1,
    pending: member.joined_at === null,
    ...whenAndWhere(member, manages),
  }
}
function presentGuest(guest: GuestRow, manages: boolean, item: string) {
  return {
    id: null,
    avatar: null,
    email: guest.email,
    guest: guest.guest_id,
    name: guest.name,
    role: guest.role,
    pending: !item,
    ...whenAndWhere(guest, manages),
  }
}
function presentLink(env: Env, link: LinkRow) {
  return { url: joinUrl(env, link.token), role: link.role, mode: link.mode }
}
function ownerOf(env: Env, space: Space) {
  return env.DB.prepare(`select u.email, u.name, ${FACE} from users u where u.id = ?`)
    .bind(space.user_id)
    .first<FaceColumns & { email: string; name: string | null }>()
}
async function subnotesOf(env: Env, spaceId: string, item: string): Promise<number> {
  if (!item) return 0
  const row = await env.DB.prepare(
    `select count(*) as many from notes r
       join notes t on t.space_id = r.space_id and t.deleted = 0 and ${inFolderOf('r', 't')}
      where r.id = ?2 and r.space_id = ?1 and t.id <> ?2 and ${under('?1', '?2', 't.id')}`,
  )
    .bind(spaceId, item)
    .first<{ many: number }>()
  return row?.many ?? 0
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
      order by length(${folderOfNote('s')}) desc, s.path limit ?3`,
  )
    .bind(space.id, item, MOST_ITEMS)
    .all<{ id: string; path: string }>()
  return await Promise.all(
    results.map(async (via) => {
      const [members, guests, link] = await Promise.all([
        space.manages ? membersOf(env, space.id, via.id) : [],
        space.manages ? guestsOf(env, space.id, via.id) : [],
        linkOf(env, space.id, via.id),
      ])
      return {
        via: { id: via.id, path: via.path },
        members: [
          ...members.map((one) => presentMember(one, space.manages)),
          ...guests.filter((one) => one.joined_at !== null).map((one) => presentGuest(one, space.manages, via.id)),
        ],
        link: link ? { role: link.role, mode: link.mode } : null,
      }
    }),
  )
}
async function sharing(env: Env, space: Reached, scope: Scope) {
  const [members, requests, guests, link, owner, used, subnotes, inherited] = await Promise.all([
    membersOf(env, space.id, scope.id),
    space.manages ? requestsOf(env, space.id, scope.id) : [],
    guestsOf(env, space.id, scope.id),
    space.manages ? linkOf(env, space.id, scope.id) : null,
    ownerOf(env, space),
    scope.id ? null : seatsUsed(env, space.id),
    subnotesOf(env, space.id, scope.id),
    inheritedOf(env, space, scope.id),
  ])
  return {
    owner: {
      email: owner?.email ?? '',
      name: owner?.name ?? null,
      ...faceOf(owner ?? { user_id: space.user_id, avatar: null }),
    },
    item: scope.path === null ? null : { id: scope.id, path: scope.path },
    members: [
      ...members.map((one) => presentMember(one, space.manages)),
      ...guests.filter((one) => one.joined_at !== null).map((one) => presentGuest(one, space.manages, scope.id)),
    ],
    requests: [
      ...requests.map((one) => ({
        ...faceOf(one),
        email: one.email,
        guest: null,
        name: one.name,
        role: one.role,
        at: one.created_at,
      })),
      ...guests
        .filter((one) => space.manages && one.joined_at === null)
        .map((one) => ({
          id: null,
          avatar: null,
          email: one.email,
          guest: one.guest_id,
          name: one.name,
          role: one.role,
          at: one.created_at,
        })),
    ],
    link: link ? presentLink(env, link) : null,
    seats: used === null ? null : { used, most: MOST_IN_A_SPACE },
    subnotes,
    inherited,
  }
}
async function seatedOrRoom(env: Env, spaceId: string, item: string, email: string): Promise<boolean> {
  if (item) return true
  const held = await env.DB.prepare(
    `select 1 as one from space_members where space_id = ?1 and email = ?2 and ${seatedMember('?3')}`,
  )
    .bind(spaceId, email, now())
    .first()
  return !!held || (await roomForASeat(env, spaceId, item))
}
export const share = new Hono<{ Bindings: Env; Variables: Variables }>()
type Shared = Context<{ Bindings: Env; Variables: Variables }>
async function told(context: Shared, kind: 'shared' | 'unshared', to: string, role?: Given): Promise<void> {
  const scope = context.get('scope')
  if (!scope.id) return
  await keepDone(context.env, [
    {
      space: spaceOf(context).id,
      note: scope.id,
      kind,
      by: byOf(context.get('who')),
      detail: role ? { to, role } : { to },
    },
  ])
}
async function guestName(env: Env, guest: string): Promise<string> {
  const row = await env.DB.prepare('select name from guests where id = ?').bind(guest).first<{ name: string }>()
  return row?.name ?? 'a guest'
}
function about(granting = false, opening = false): MiddlewareHandler<{ Bindings: Env; Variables: Variables }> {
  return async (context, next) => {
    const space = spaceOf(context)
    const scope = await scopeOf(context.env, space.id, context.req.query('item'))
    if (!scope) return context.json({ error: NO_SUCH_NOTE }, 404)
    if (granting && scope.web) return context.json({ error: WEB_NOTE_UNSHARED }, 400)
    if (opening && scope.path !== null && !sharesAlone(scope.path) && !isChatPointer(scope.path)) {
      return context.json({ error: NOT_ALONE }, 422)
    }
    context.set('scope', scope)
    await next()
  }
}
share.get('/:id/share', atLeast('read'), about(), async (context) => {
  const space = spaceOf(context)
  const scope = context.get('scope')
  if (scope.id && !space.manages) return context.json({ error: ONLY_THOSE_WHO_MANAGE }, 403)
  return context.json(await sharing(context.env, space, scope))
})
share.post('/:id/share/invite', manages(), about(true, true), async (context) => {
  const space = spaceOf(context)
  const scope = context.get('scope')
  const caller = context.get('user')
  const body = await readBody(context)
  const given = body.text('email', EMAIL_LIMIT)
  const asked = body.text('role', 16)
  if (body.problem) return context.json({ error: body.problem }, 400)
  const email = await accountAddress(context.env, normaliseEmail(given ?? ''))
  const granted = grantedRole(asked, scope)
  if (!isEmail(email)) return context.json({ error: NOT_AN_EMAIL }, 400)
  if (!granted) return context.json({ error: SAY_WHICH_ROLE }, 400)
  const { role } = granted
  const owner = await ownerOf(context.env, space)
  if (email === caller.email || email === owner?.email) {
    return context.json({ error: scope.id ? 'this note is already yours' : 'this space is already yours' }, 409)
  }
  const held = await membersOf(context.env, space.id, scope.id)
  if (held.length >= MOST_MEMBERS && !held.some((one) => one.email === email)) {
    return context.json({ error: SPACE_IS_FULL }, 409)
  }
  if (!(await seatedOrRoom(context.env, space.id, scope.id, email))) {
    return context.json({ error: NO_SEAT_LEFT }, 409)
  }
  if (!(await roomForAnItem(context.env, space.id, scope.id))) {
    return context.json({ error: TOO_MANY_ITEMS }, 409)
  }
  const may = await mayMail(context.env, email, machineOf(context.req))
  if (may.refusal) return refusedMail(context, may.refusal)
  const before = held.find((one) => one.email === email)?.role
  const token = randomToken()
  const invited = await context.env.DB.prepare(
    `insert into space_members (space_id, email, item, role, admin, invite_hash, expires_at, created_at)
     select ?1, ?2, ?3, ?4, ?10, ?5, ?6, ?7
      where ${roomForMember('?1', '?2', '?3', '?8')} and ${roomForItem('?1', '?3', '?9')}
        and ${roomForPerson('?1', '?3', '?7', '?2')}
     on conflict(space_id, email, item) do update set
       role = excluded.role,
       admin = excluded.admin,
       invite_hash = excluded.invite_hash,
       expires_at = excluded.expires_at`,
  )
    .bind(
      space.id,
      email,
      scope.id,
      role,
      await sha256(token),
      now() + INVITE_TTL,
      now(),
      MOST_MEMBERS,
      MOST_ITEMS,
      granted.admin ? 1 : 0,
    )
    .run()
  if (!invited.meta.changes) {
    const error = !(await roomForAnItem(context.env, space.id, scope.id))
      ? TOO_MANY_ITEMS
      : (await seatedOrRoom(context.env, space.id, scope.id, email))
        ? SPACE_IS_FULL
        : NO_SEAT_LEFT
    return context.json({ error }, 409)
  }
  await onceShared(context.env, space.id, scope.id)
  await context.env.DB.prepare('delete from space_requests where space_id = ? and email = ? and item = ?')
    .bind(space.id, email, scope.id)
    .run()
  if (before !== role) await told(context, 'shared', email, role)
  if (before === 'write' && role === 'read') {
    await roomsRevoked(context.env, space.id, await accountAt(context.env, email), 'read', scope.id)
  }
  if (may.ok) {
    const message = inviteMessage({
      space: space.name,
      item: scope.path === null ? null : itemName(scope.path),
      from: personName(caller),
      role,
      link: joinUrl(context.env, token),
    })
    if (!(await mailer(context.env).send(email, message.subject, message))) {
      await forgetMailed(context.env, email)
    }
  }
  return context.json(await sharing(context.env, space, scope))
})
share.patch('/:id/share/members/:email', manages(), about(true), async (context) => {
  const space = spaceOf(context)
  const scope = context.get('scope')
  const body = await readBody(context)
  const asked = body.text('role', 16)
  if (body.problem) return context.json({ error: body.problem }, 400)
  const granted = grantedRole(asked, scope)
  if (!granted) return context.json({ error: SAY_WHICH_ROLE }, 400)
  const { role } = granted
  const email = normaliseEmail(context.req.param('email'))
  const held = await context.env.DB.prepare(
    'select role from space_members where space_id = ? and email = ? and item = ?',
  )
    .bind(space.id, email, scope.id)
    .first<{ role: Given }>()
  if (!held) return context.json({ error: 'nobody by that address' }, 404)
  await context.env.DB.prepare(
    'update space_members set role = ?, admin = ? where space_id = ? and email = ? and item = ?',
  )
    .bind(role, granted.admin ? 1 : 0, space.id, email, scope.id)
    .run()
  if (held.role === 'write' && role === 'read') {
    await roomsRevoked(context.env, space.id, await accountAt(context.env, email), 'read', scope.id)
  }
  return context.json(await sharing(context.env, space, scope))
})
share.delete('/:id/share/members/:email', manages(), about(), async (context) => {
  const space = spaceOf(context)
  const scope = context.get('scope')
  const email = normaliseEmail(context.req.param('email'))
  const gone = await context.env.DB.prepare('delete from space_members where space_id = ? and email = ? and item = ?')
    .bind(space.id, email, scope.id)
    .run()
  if (gone.meta.changes) await told(context, 'unshared', email)
  await roomsRevoked(context.env, space.id, await accountAt(context.env, email), 'none', scope.id)
  return context.json(await sharing(context.env, space, scope))
})
share.post('/:id/share/trust', atLeast('owner'), async (context) => {
  await trustAgain(context.env, spaceOf(context).id)
  return context.json({ ok: true })
})
share.delete('/:id/share/me', atLeast('read'), async (context) => {
  const space = spaceOf(context)
  const who = context.get('who')
  if (space.role === 'owner') return context.json({ error: 'this space is yours' }, 409)
  if (who.kind === 'guest') {
    await context.env.DB.prepare("delete from guest_members where space_id = ? and guest_id = ? and item = ''")
      .bind(space.id, who.guest.id)
      .run()
    await forgetEmptyGuest(context.env, who.guest.id)
    await roomsRevoked(context.env, space.id, who.guest.id, 'none')
    return context.json({ ok: true })
  }
  await context.env.DB.prepare("delete from space_members where space_id = ? and email = ? and item = ''")
    .bind(space.id, who.user.email)
    .run()
  await roomsRevoked(context.env, space.id, who.user.id, 'none')
  return context.json({ ok: true })
})
share.put('/:id/share/link', manages(), about(true, true), async (context) => {
  const space = spaceOf(context)
  const scope = context.get('scope')
  const body = await readBody(context)
  const askedRole = body.text('role', 16)
  const askedMode = body.text('mode', 16)
  if (body.problem) return context.json({ error: body.problem }, 400)
  const role = givenRole(askedRole)
  const mode = isMode(askedMode) ? askedMode : null
  if (!role) return context.json({ error: 'say whether the link may write or read' }, 400)
  if (!mode) return context.json({ error: 'say whether the link asks first' }, 400)
  if (!(await roomForAnItem(context.env, space.id, scope.id))) {
    return context.json({ error: TOO_MANY_ITEMS }, 409)
  }
  const held = await linkOf(context.env, space.id, scope.id)
  const token = held?.token ?? randomToken()
  const linked = await context.env.DB.prepare(
    `insert into space_links (space_id, item, token, role, mode, created_at)
     select ?1, ?2, ?3, ?4, ?5, ?6 where ${roomForItem('?1', '?2', '?7')}
     on conflict(space_id, item) do update set role = excluded.role, mode = excluded.mode`,
  )
    .bind(space.id, scope.id, token, role, mode, now(), MOST_ITEMS)
    .run()
  if (!linked.meta.changes) return context.json({ error: TOO_MANY_ITEMS }, 409)
  const opened = held?.mode === 'open'
  if (mode === 'open' && (!opened || held.role !== role)) await told(context, 'shared', 'link', role)
  if (mode !== 'open' && opened) await told(context, 'unshared', 'link')
  return context.json(await sharing(context.env, space, scope))
})
share.delete('/:id/share/link', manages(), about(), async (context) => {
  const space = spaceOf(context)
  const scope = context.get('scope')
  const opened = (await linkOf(context.env, space.id, scope.id))?.mode === 'open'
  const waiting = await context.env.DB.prepare(
    `select guest_id from guest_members
      where space_id = ? and item = ? and joined_at is null and declined_at is null`,
  )
    .bind(space.id, scope.id)
    .all<{ guest_id: string }>()
  await context.env.DB.batch([
    context.env.DB.prepare('delete from space_links where space_id = ? and item = ?').bind(space.id, scope.id),
    context.env.DB.prepare('delete from space_requests where space_id = ? and item = ?').bind(space.id, scope.id),
    context.env.DB.prepare(
      `delete from guest_members
        where space_id = ? and item = ? and joined_at is null and declined_at is null`,
    ).bind(space.id, scope.id),
  ])
  for (const { guest_id } of waiting.results) await forgetEmptyGuest(context.env, guest_id)
  if (opened) await told(context, 'unshared', 'link')
  return context.json(await sharing(context.env, space, scope))
})
share.post('/:id/share/requests/:email', manages(), about(true), async (context) => {
  const space = spaceOf(context)
  const scope = context.get('scope')
  const email = normaliseEmail(context.req.param('email'))
  const waiting = await context.env.DB.prepare(
    'select role from space_requests where space_id = ? and email = ? and item = ?',
  )
    .bind(space.id, email, scope.id)
    .first<{ role: Given }>()
  if (!waiting) return context.json({ error: 'nobody by that address' }, 404)
  const before = await context.env.DB.prepare(
    'select role from space_members where space_id = ? and email = ? and item = ?',
  )
    .bind(space.id, email, scope.id)
    .first<{ role: Given }>()
  const admitted = await context.env.DB.prepare(
    `insert into space_members (space_id, email, item, role, joined_at, created_at)
     select ?1, ?2, ?3, ?4, ?5, ?5
      where ${roomForMember('?1', '?2', '?3', '?6')} and ${roomForPerson('?1', '?3', '?5', '?2')}
     on conflict(space_id, email, item) do update set
       role = excluded.role,
       ${arrived('excluded.joined_at')}`,
  )
    .bind(space.id, email, scope.id, waiting.role, now(), MOST_MEMBERS)
    .run()
  if (!admitted.meta.changes) {
    const error = (await seatedOrRoom(context.env, space.id, scope.id, email)) ? SPACE_IS_FULL : NO_SEAT_LEFT
    return context.json({ error }, 409)
  }
  await onceShared(context.env, space.id, scope.id)
  await context.env.DB.prepare('delete from space_requests where space_id = ? and email = ? and item = ?')
    .bind(space.id, email, scope.id)
    .run()
  if (before?.role !== waiting.role) await told(context, 'shared', email, waiting.role)
  if (before?.role === 'write' && waiting.role === 'read') {
    await roomsRevoked(context.env, space.id, await accountAt(context.env, email), 'read', scope.id)
  }
  return context.json(await sharing(context.env, space, scope))
})
share.delete('/:id/share/requests/:email', manages(), about(), async (context) => {
  const space = spaceOf(context)
  const scope = context.get('scope')
  const email = normaliseEmail(context.req.param('email'))
  await context.env.DB.prepare('delete from space_requests where space_id = ? and email = ? and item = ?')
    .bind(space.id, email, scope.id)
    .run()
  return context.json(await sharing(context.env, space, scope))
})
function guestIdOf(context: { req: { param: (name: string) => string | undefined } }): string {
  return (context.req.param('guest') ?? '').slice(0, ID_LIMIT)
}
share.post('/:id/share/guests/:guest', manages(), about(true), async (context) => {
  const space = spaceOf(context)
  const scope = context.get('scope')
  const guest = guestIdOf(context)
  const admitted = await context.env.DB.prepare(
    `update guest_members set joined_at = ?1
      where space_id = ?2 and guest_id = ?3 and item = ?4
        and joined_at is null and declined_at is null
        and (select count(*) from guest_members
              where space_id = ?2 and item = ?4 and joined_at is not null) < ?5
        and ${roomForPerson('?2', '?4', '?1')}`,
  )
    .bind(now(), space.id, guest, scope.id, MOST_GUESTS)
    .run()
  if (!admitted.meta.changes) {
    const waiting = await context.env.DB.prepare(
      `select 1 as one from guest_members
        where space_id = ? and guest_id = ? and item = ?
          and joined_at is null and declined_at is null`,
    )
      .bind(space.id, guest, scope.id)
      .first()
    if (!waiting) return context.json({ error: 'nobody is waiting by that name' }, 404)
    const error = (await roomForASeat(context.env, space.id, scope.id)) ? SPACE_IS_FULL : NO_SEAT_LEFT
    return context.json({ error }, 409)
  }
  await onceShared(context.env, space.id, scope.id)
  const joined = await context.env.DB.prepare(
    'select role from guest_members where space_id = ? and guest_id = ? and item = ?',
  )
    .bind(space.id, guest, scope.id)
    .first<{ role: Given }>()
  await told(context, 'shared', await guestName(context.env, guest), joined?.role)
  return context.json(await sharing(context.env, space, scope))
})
share.patch('/:id/share/guests/:guest', manages(), about(true), async (context) => {
  const space = spaceOf(context)
  const scope = context.get('scope')
  const guest = guestIdOf(context)
  const body = await readBody(context)
  const asked = body.text('role', 16)
  if (body.problem) return context.json({ error: body.problem }, 400)
  const role = givenRole(asked)
  if (!role) return context.json({ error: SAY_WHICH_ROLE }, 400)
  const held = await context.env.DB.prepare(
    'select role from guest_members where space_id = ? and guest_id = ? and item = ?',
  )
    .bind(space.id, guest, scope.id)
    .first<{ role: Given }>()
  if (!held) return context.json({ error: 'nobody by that name' }, 404)
  await context.env.DB.prepare('update guest_members set role = ? where space_id = ? and guest_id = ? and item = ?')
    .bind(role, space.id, guest, scope.id)
    .run()
  if (held.role === 'write' && role === 'read') {
    await roomsRevoked(context.env, space.id, guest, 'read', scope.id)
  }
  return context.json(await sharing(context.env, space, scope))
})
share.delete('/:id/share/guests/:guest', manages(), about(), async (context) => {
  const space = spaceOf(context)
  const scope = context.get('scope')
  const guest = guestIdOf(context)
  const held = await context.env.DB.prepare(
    'select joined_at from guest_members where space_id = ? and guest_id = ? and item = ?',
  )
    .bind(space.id, guest, scope.id)
    .first<{ joined_at: number | null }>()
  const declined =
    held?.joined_at === null
      ? (
          await context.env.DB.prepare(
            `update guest_members set declined_at = ?
              where space_id = ? and guest_id = ? and item = ? and joined_at is null`,
          )
            .bind(now(), space.id, guest, scope.id)
            .run()
        ).meta.changes
      : 0
  if (!declined) {
    const name = await guestName(context.env, guest)
    await context.env.DB.prepare('delete from guest_members where space_id = ? and guest_id = ? and item = ?')
      .bind(space.id, guest, scope.id)
      .run()
    if (held?.joined_at) await told(context, 'unshared', name)
    await forgetEmptyGuest(context.env, guest)
    await roomsRevoked(context.env, space.id, guest, 'none', scope.id)
  }
  return context.json(await sharing(context.env, space, scope))
})
interface SharedRow {
  id: string
  path: string
  updated_at: number
  role: Given
  space_id: string
  space_name: string
  vault: string | null
  owner_name: string | null
  owner_email: string
}
const SHARED_WITH_ME = `select n.id, n.path, n.updated_at, m.role,
    sp.id as space_id, sp.name as space_name, sp.vault, u.name as owner_name, u.email as owner_email
  from space_members m
  join notes n on n.id = m.item and n.deleted = 0 and not ${webNoteIn('n')}
  join spaces sp on sp.id = m.space_id and sp.deleted = 0
  join users u on u.id = sp.user_id
 where m.email = ?1 and m.item <> ''
 order by u.email, n.path limit ?2`
const GUEST_SHARED_WITH_ME = `select n.id, n.path, n.updated_at, g.role,
    sp.id as space_id, sp.name as space_name, sp.vault, u.name as owner_name, u.email as owner_email
  from guest_members g
  join notes n on n.id = g.item and n.deleted = 0 and not ${webNoteIn('n')}
  join spaces sp on sp.id = g.space_id and sp.deleted = 0
  join users u on u.id = sp.user_id
 where g.guest_id = ?1 and g.item <> '' and g.joined_at is not null
 order by u.email, n.path limit ?2`
export function presentItem(item: {
  id: string
  path: string
  updatedAt: number
  role: Given
  space: { id: string; name: string; vault?: string | null }
  owner: { name: string | null; email: string }
}) {
  return {
    id: item.id,
    path: item.path,
    name: itemName(item.path),
    role: item.role,
    updatedAt: item.updatedAt,
    owner: { name: personName(item.owner) },
    space: { id: item.space.id, name: item.space.name, vault: typeof item.space.vault === 'string' },
  }
}
function presentShared(row: SharedRow) {
  return presentItem({
    id: row.id,
    path: row.path,
    updatedAt: row.updated_at,
    role: row.role,
    space: { id: row.space_id, name: row.space_name, vault: row.vault },
    owner: { name: row.owner_name, email: row.owner_email },
  })
}
export const sharedWithMe = new Hono<{ Bindings: Env; Variables: Variables }>()
sharedWithMe.get('/', async (context) => {
  const who = context.get('who')
  const { results } =
    who.kind === 'user'
      ? await context.env.DB.prepare(SHARED_WITH_ME).bind(who.user.email, MOST_ITEMS).all<SharedRow>()
      : await context.env.DB.prepare(GUEST_SHARED_WITH_ME).bind(who.guest.id, MOST_ITEMS).all<SharedRow>()
  return context.json({ shared: results.map(presentShared) })
})
const MOST_IN_A_TREE = 2000
interface TreeNote {
  id: string
  path: string
  updated_at: number
  kind: string | null
  meta: string | null
  front: string | null
  front_rev: number | null
}
function treeRow(path: string, kind: string, paths: ReadonlySet<string>): boolean {
  if (path.split('/').some((part) => part.startsWith('.')) || isChatTarget(path)) return false
  if (kind !== 'file') return true
  const holder = holderOf(path)
  return isPdfTarget(path) && !(holder && paths.has(holder))
}
function arrangedWithin(raw: string, folder: string): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const [key, names] of Object.entries(readArranged(raw))) {
    const at = `${key}/`
    if (at === folder) out[''] = names
    else if (at.startsWith(folder)) out[key.slice(folder.length)] = names
  }
  return out
}
sharedWithMe.get('/:noteId/tree', async (context) => {
  const who = context.get('who')
  const found = await reachedNote(context.env, who, context.req.param('noteId').slice(0, ID_LIMIT))
  if (!found || found.note.deleted) return context.json({ error: NO_SUCH_NOTE }, 404)
  const root = found.note
  const { results } = await context.env.DB.prepare(
    `select t.id, t.path, t.updated_at, t.kind, t.meta, t.front, t.front_rev from notes r
       join notes t on t.space_id = r.space_id and t.deleted = 0 and ${inFolderOf('r', 't')}
      where r.id = ?2 and r.space_id = ?1 and t.id <> ?2
        and (t.kind = 'file' or ${under('?1', '?2', 't.id')}) and not ${keptFrom('t', '?3')}
      order by t.path limit ?4`,
  )
    .bind(root.space_id, root.id, whoIs(who), MOST_IN_A_TREE)
    .all<TreeNote>()
  const shut = await programShut(context.env, who)
  const folder = root.path.slice(0, root.path.lastIndexOf('/') + 1)
  const space = await context.env.DB.prepare('select arranged, icons, tints from spaces where id = ?')
    .bind(root.space_id)
    .first<{ arranged: string | null; icons: string | null; tints: string | null }>()
  const own = await context.env.DB.prepare('select meta, front, front_rev from notes where id = ?')
    .bind(root.id)
    .first<Pick<TreeNote, 'meta' | 'front' | 'front_rev'>>()
  const inside = (path: string) => path.slice(folder.length)
  const listed: TreeNote[] = [
    {
      id: root.id,
      path: root.path,
      updated_at: root.updated_at,
      kind: root.kind ?? null,
      meta: own?.meta ?? null,
      front: own?.front ?? null,
      front_rev: own?.front_rev ?? null,
    },
    ...results.slice(0, MOST_IN_A_TREE - 1),
  ]
  listed.sort((one, other) => (one.path < other.path ? -1 : one.path > other.path ? 1 : 0))
  const paths = new Set(listed.map((one) => inside(one.path)))
  const shown = listed.filter(
    (one) =>
      one.path.startsWith(folder) &&
      !shut?.(root.space_id, one.path) &&
      (one.id === root.id || treeRow(inside(one.path), one.kind ?? '', paths)),
  )
  const looks = await looksOf(context.env, root.space_id, shown, space?.icons ?? null, space?.tints ?? null)
  const file = inside(root.path)
  const heads =
    !!folder && (/^_?index\.md$/i.test(file) || file.replace(/\.md$/i, '') === folder.slice(0, -1).split('/').pop())
  const folders = Object.fromEntries(
    [...looks.folders].flatMap(([key, look]) =>
      !heads ? [] : `${key}/` === folder ? [['', look]] : key.startsWith(folder) ? [[inside(key), look]] : [],
    ),
  )
  return context.json({
    root: { id: root.id, path: inside(root.path) },
    arranged: arrangedWithin(space?.arranged ?? '{}', folder),
    ...(Object.keys(folders).length ? { folders } : {}),
    notes: shown.map((one) => ({
      id: one.id,
      path: inside(one.path),
      title: itemName(one.path),
      kind: one.kind === 'file' ? 'file' : kindOfName(one.path),
      updatedAt: one.updated_at,
      ...looks.notes.get(one.id),
    })),
  })
})
sharedWithMe.delete('/:noteId', async (context) => {
  const who = context.get('who')
  const noteId = context.req.param('noteId').slice(0, ID_LIMIT)
  const note = await context.env.DB.prepare('select id, space_id from notes where id = ?')
    .bind(noteId)
    .first<Pick<Note, 'id' | 'space_id'>>()
  if (note && who.kind === 'guest') {
    await context.env.DB.prepare('delete from guest_members where space_id = ? and guest_id = ? and item = ?')
      .bind(note.space_id, who.guest.id, note.id)
      .run()
    await forgetEmptyGuest(context.env, who.guest.id)
    await roomsRevoked(context.env, note.space_id, who.guest.id, 'none', note.id)
  }
  if (note && who.kind === 'user') {
    await context.env.DB.prepare('delete from space_members where space_id = ? and email = ? and item = ?')
      .bind(note.space_id, who.user.email, note.id)
      .run()
    await roomsRevoked(context.env, note.space_id, who.user.id, 'none', note.id)
  }
  return context.json({ ok: true })
})
