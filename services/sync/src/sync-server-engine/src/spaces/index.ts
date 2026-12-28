import { isIcon, LONGEST_PICTURE_ICON } from '@orden/sync-core'
import { Hono } from 'hono'
import {
  type App,
  type Env,
  guestIsIn,
  laterOf,
  newId,
  now,
  pokeSpace,
  readBody,
  releaseDomain,
  type Role,
  type Space,
  type Whoever,
} from '../../../sync-server/src/api'
import { roomsRevoked } from '../rooms'
import { facesIn } from '../people/seen'
import { bookmarks, ownBookmarks } from './bookmarks'
import { isTint, stamped } from './columns'
import { spaceFiles } from './files'
import { answers } from './answers'
import { published } from './published'
import { setup } from './setup'
import { share } from './share'
import {
  atLeast,
  TOO_MANY_SPACES,
  itemsLinkedIn,
  itemsSharedIn,
  itemsWithFolderIn,
  LISTED,
  type Listed,
  notesAmong,
  onceSharedAmong,
  presentListed,
  presentSetup,
  presentSpace,
  ONLY_THOSE_WHO_MANAGE,
  SETUP,
  type Setup,
  sharedAmong,
  spaceMade,
  spaceOf,
  withoutSetup,
} from './space'

const SPACE_NAME_LIMIT = 80
function spaceName(given: string): string {
  return given.replace(/\p{Cc}/gu, '').replace(/^[\s\p{Cf}]+|[\s\p{Cf}]+$/gu, '')
}
const ID_LIMIT = 64
const SPACE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const NOT_A_NEW_ID = 'no space can be made with that id'
const NOT_AN_ICON = 'that is not an icon: an icon name, an emoji, or a small PNG picture'
const NOT_A_TINT = 'that is not a colour an icon is drawn in'
const MOST_IN_ORDER = 500
export const spaces = new Hono<App>()
const MOST_LISTED_WITH_SETUP = 8 * 1024 * 1024
const UPDATE_ORDEN = 'your spaces keep more icons and settings than this version of Orden can load: update Orden'
const HELD = `sum(${SETUP.map((one) => `coalesce(length(sp.${one}), 0)`).join(' + ')}) as held`
const rowOf = (columns: readonly string[]) => columns.map((one) => `sp.${one}`).join(', ')
const reachableBy = (said: string) => `select ${said},
    case when sp.user_id = ?1 then 'owner' else m.role end as role,
    coalesce(m.admin, 0) as admin
  from spaces sp
  left join space_members m on m.space_id = sp.id and m.email = ?2 and m.item = ''
 where sp.deleted = ?3 and (sp.user_id = ?1 or m.role is not null)
 order by case when sp.user_id = ?1 then 0 else 1 end, sp.position, sp.created_at
 limit ?4`
const reachableByGuest = (said: string) => `select ${said}, g.role as role
  from spaces sp
  join guest_members g on g.space_id = sp.id and g.guest_id = ?1 and g.item = '' and ${guestIsIn('g')}
 where sp.deleted = ?2
 order by sp.position, sp.created_at
 limit ?3`
async function reachable<Row>(env: Env, who: Whoever, deleted: 0 | 1, said: string) {
  const asked =
    who.kind === 'guest'
      ? env.DB.prepare(reachableByGuest(said)).bind(who.guest.id, deleted, MOST_IN_ORDER)
      : env.DB.prepare(reachableBy(said)).bind(who.user.id, who.user.email, deleted, MOST_IN_ORDER)
  return (await asked.all<Row & { role: Role; admin?: number }>()).results
}
async function lockedFor(env: Env, who: Whoever): Promise<string[]> {
  if (who.kind === 'user') return []
  const { results } = await env.DB.prepare(
    `select g.space_id as id from guest_members g join spaces sp on sp.id = g.space_id and sp.deleted = 0
      where g.guest_id = ? and g.item = '' and g.joined_at is not null and not ${guestIsIn('g')} limit ?`,
  )
    .bind(who.guest.id, MOST_IN_ORDER)
    .all<{ id: string }>()
  return results.map((one) => one.id)
}
spaces.get('/', async (context) => {
  const who = context.get('who')
  const mine = who.kind === 'user' ? who.user.id : null
  const whole = context.req.query('setup') !== 'apart'
  if (whole) {
    const [all] = await reachable<{ held: number | null }>(context.env, who, 0, HELD)
    if ((all?.held ?? 0) > MOST_LISTED_WITH_SETUP) return context.json({ error: UPDATE_ORDEN }, 413)
  }
  const said = rowOf(whole ? [...LISTED, ...SETUP] : LISTED)
  const results = await reachable<Listed & Partial<Setup>>(context.env, who, 0, said)
  const every = results.map((one) => one.id)
  const own = results.filter((one) => one.user_id === mine).map((one) => one.id)
  const shared = await sharedAmong(context.env, own)
  const items = await itemsSharedIn(context.env, own)
  const withFolder = await itemsWithFolderIn(context.env, own)
  const once = await onceSharedAmong(context.env, own)
  const linked = await itemsLinkedIn(context.env, every)
  const together = results.filter((one) => one.user_id !== mine || shared.has(one.id)).map((one) => one.id)
  const faces = mine ? await facesIn(context.env, mine, together) : new Map<string, string[]>()
  const gone = await reachable<{ id: string }>(context.env, who, 1, 'sp.id')
  const held = await notesAmong(context.env, every)
  const asking = who.program === true
  const marks = await ownBookmarks(context.env, who, every)
  return context.json({
    spaces: results.map((one) => {
      const view = {
        ...(whole ? presentSetup(one as Setup) : {}),
        ...presentListed(
          one,
          context.env,
          one.role,
          shared.has(one.id),
          held.get(one.id) ?? 0,
          items.get(one.id) ?? [],
          one.role !== 'owner' && one.admin === 1,
          marks.get(one.id) ?? [],
        ),
        sharedWithFolder: withFolder.get(one.id) ?? [],
        people: faces.get(one.id) ?? [],
        onceShared: once.spaces.has(one.id),
        onceSharedItems: once.items.get(one.id) ?? [],
        linkedItems: linked.get(one.id) ?? [],
      }
      return asking ? withoutSetup(view) : view
    }),
    deleted: gone.map((one) => one.id),
    ...(who.kind === 'guest' ? { locked: await lockedFor(context.env, who) } : {}),
  })
})
spaces.post('/', async (context) => {
  const user = context.get('user')
  const body = await readBody(context)
  const name = body.text('name', SPACE_NAME_LIMIT)
  const id = body.text('id', ID_LIMIT) ?? newId()
  if (body.problem) return context.json({ error: body.problem }, 400)
  const label = spaceName(name ?? '')
  if (!label) return context.json({ error: 'give the space a name' }, 400)
  if (!SPACE_ID.test(id)) return context.json({ error: NOT_A_NEW_ID }, 400)
  const made = await spaceMade(context.env, id, user.id, label).first<Space>()
  if (made) return context.json({ space: presentSpace(made, context.env) }, 201)
  const held = await context.env.DB.prepare('select * from spaces where id = ?').bind(id).first<Space>()
  if (!held) return context.json({ error: TOO_MANY_SPACES }, 409)
  if (held.user_id !== user.id || held.deleted) return context.json({ error: NOT_A_NEW_ID }, 400)
  return context.json({ space: presentSpace(held, context.env) })
})
spaces.put('/order', async (context) => {
  const user = context.get('user')
  const body = await readBody(context)
  const order = body.texts('order', MOST_IN_ORDER, ID_LIMIT)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!order) return context.json({ error: 'send an order' }, 400)
  await context.env.DB.prepare(
    `update spaces set position = placed.at
       from (select s.id, row_number() over (order by o.at is null, o.at, s.position, s.created_at) - 1 as at
               from spaces s left join (select value, min(key) as at from json_each(?2) group by value) o on o.value = s.id
              where s.user_id = ?1 and s.deleted = 0) placed
      where spaces.id = placed.id`,
  )
    .bind(user.id, JSON.stringify(order))
    .run()
  return context.json({ ok: true })
})
spaces.get('/:id/setup', atLeast('read'), (context) => {
  const space = spaceOf(context)
  return context.json({ ...presentSetup(space), updatedAt: space.updated_at })
})
spaces.patch('/:id', atLeast('write'), async (context) => {
  const space = spaceOf(context)
  const body = await readBody(context)
  const name = body.text('name', SPACE_NAME_LIMIT)
  const icon = body.nullableText('icon', LONGEST_PICTURE_ICON)
  const tint = body.nullableText('tint', ID_LIMIT)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (name !== undefined && !space.manages) {
    return context.json({ error: ONLY_THOSE_WHO_MANAGE }, 403)
  }
  const label = name === undefined ? null : spaceName(name)
  if (label === '') return context.json({ error: 'give the space a name' }, 400)
  if (typeof icon === 'string' && !isIcon(icon)) return context.json({ error: NOT_AN_ICON }, 400)
  if (typeof tint === 'string' && !isTint(tint)) return context.json({ error: NOT_A_TINT }, 400)
  const written = await context.env.DB.prepare(
    `update spaces set
       name = coalesce(?1, name),
       icon = case when ?2 then ?3 else icon end,
       tint = case when (case when ?2 then ?3 else icon end) is null then null
                   when ?4 then ?5 else tint end,
       ${stamped('?6')}
     where id = ?7
     returning name, icon, tint`,
  )
    .bind(label, icon === undefined ? 0 : 1, icon ?? null, tint === undefined ? 0 : 1, tint ?? null, now(), space.id)
    .first<{ name: string; icon: string | null; tint: string | null }>()
  const held = written ?? { name: space.name, icon: space.icon, tint: space.tint }
  return context.json({
    space: presentSpace(
      { ...space, ...held },
      context.env,
      space.role,
      false,
      0,
      [],
      space.manages && space.role !== 'owner',
      (await ownBookmarks(context.env, context.get('who'), [space.id])).get(space.id) ?? [],
    ),
  })
})
spaces.delete('/:id', atLeast('owner'), async (context) => {
  const space = spaceOf(context)
  const at = now()
  await context.env.DB.prepare(
    `update spaces
        set deleted = 1, deleted_at = ?, blog_enabled = 0, blog_subdomain = null, blog_domain = null,
            blog_domain_token = null, blog_domain_verified_at = null,
            blog_note = null, ${stamped('?')}
      where id = ?`,
  )
    .bind(at, at, space.id)
    .run()
  if (space.blog_domain) await releaseDomain(context.env, space.blog_domain)
  await roomsRevoked(context.env, space.id, 'everyone', 'none')
  await pokeSpace(context.env, laterOf(context), space.id, 0)
  return context.json({ ok: true })
})
spaces.route('/', published)
spaces.route('/', answers)
spaces.route('/', bookmarks)
spaces.route('/', setup)
spaces.route('/', spaceFiles)
spaces.route('/', share)
