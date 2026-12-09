import { isIcon, LONGEST_PICTURE_ICON } from '@orden/sync-core'
import { Hono } from 'hono'
import {
  chunks,
  type Env,
  now,
  readBody,
  releaseDomain,
  type Role,
  type Space,
  type Variables,
  type Whoever,
} from '../../../sync-server/src/api'
import { spaceEnded } from '../rooms'
import { facesIn } from '../people/seen'
import { spaceArranged } from './arranged'
import { bookmarks, ownBookmarks } from './bookmarks'
import { spaceExcluded } from './excluded'
import { spaceArchived } from './archived'
import { spaceFiles } from './files'
import { spaceGraph } from './graph'
import { spaceSort } from './sort'
import { folderIcons, isTint } from './icons'
import { answers } from './answers'
import { published } from './published'
import { share } from './share'
import { spaceVault } from './vault'
import {
  addSpace,
  atLeast,
  TOO_MANY_SPACES,
  itemsLinkedIn,
  itemsSharedIn,
  notesAmong,
  onceSharedAmong,
  presentSpace,
  ONLY_THOSE_WHO_MANAGE,
  sharedAmong,
  spaceOf,
  withoutSetup,
} from './space'

const SPACE_NAME_LIMIT = 80
function spaceName(given: string): string {
  return given.replace(/\p{Cc}/gu, '').replace(/^[\s\p{Cf}]+|[\s\p{Cf}]+$/gu, '')
}
const ID_LIMIT = 64
const NOT_AN_ICON = 'that is not an icon: an icon name, an emoji, or a small PNG picture'
const NOT_A_TINT = 'that is not a colour an icon is drawn in'
const MOST_IN_ORDER = 500
export const spaces = new Hono<{ Bindings: Env; Variables: Variables }>()
const REACHABLE = `select sp.*,
    case when sp.user_id = ?1 then 'owner' else m.role end as role,
    coalesce(m.admin, 0) as admin
  from spaces sp
  left join space_members m on m.space_id = sp.id and m.email = ?2 and m.item = ''
 where sp.deleted = ?3 and (sp.user_id = ?1 or m.role is not null)
 order by case when sp.user_id = ?1 then 0 else 1 end, sp.position, sp.created_at
 limit ?4`
async function reachable(env: Env, who: Whoever, deleted: 0 | 1) {
  if (who.kind === 'guest') return []
  const { results } = await env.DB.prepare(REACHABLE)
    .bind(who.user.id, who.user.email, deleted, MOST_IN_ORDER)
    .all<Space & { role: Role; admin?: number }>()
  return results
}
async function lockedFor(env: Env, who: Whoever): Promise<string[]> {
  if (who.kind === 'user') return []
  const { results } = await env.DB.prepare(
    `select g.space_id as id from guest_members g join spaces sp on sp.id = g.space_id and sp.deleted = 0
      where g.guest_id = ? and g.item = '' and g.joined_at is not null limit ?`,
  )
    .bind(who.guest.id, MOST_IN_ORDER)
    .all<{ id: string }>()
  return results.map((one) => one.id)
}
spaces.get('/', async (context) => {
  const who = context.get('who')
  const mine = who.kind === 'user' ? who.user.id : null
  const results = await reachable(context.env, who, 0)
  const own = results.filter((one) => one.user_id === mine).map((one) => one.id)
  const shared = await sharedAmong(context.env, own)
  const items = await itemsSharedIn(context.env, own)
  const once = await onceSharedAmong(context.env, own)
  const linked = mine
    ? await itemsLinkedIn(
        context.env,
        results.map((one) => one.id),
      )
    : new Map<string, string[]>()
  const together = results.filter((one) => one.user_id !== mine || shared.has(one.id)).map((one) => one.id)
  const faces = mine ? await facesIn(context.env, mine, together) : new Map<string, string[]>()
  const gone = await reachable(context.env, who, 1)
  const held = await notesAmong(
    context.env,
    results.map((one) => one.id),
  )
  const asking = context.get('who').program === true
  const marks = await ownBookmarks(
    context.env,
    who,
    results.map((one) => one.id),
  )
  return context.json({
    spaces: results.map((one) => {
      const view = {
        ...presentSpace(
          one,
          context.env,
          one.role,
          shared.has(one.id),
          held.get(one.id) ?? 0,
          items.get(one.id) ?? [],
          one.role !== 'owner' && one.admin === 1,
          marks.get(one.id) ?? [],
        ),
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
  if (body.problem) return context.json({ error: body.problem }, 400)
  const label = spaceName(name ?? '')
  if (!label) return context.json({ error: 'give the space a name' }, 400)
  const space = await addSpace(context.env, user.id, label)
  if (!space) return context.json({ error: TOO_MANY_SPACES }, 409)
  return context.json({ space: presentSpace(space, context.env) }, 201)
})
spaces.put('/order', async (context) => {
  const user = context.get('user')
  const body = await readBody(context)
  const order = body.texts('order', MOST_IN_ORDER, ID_LIMIT)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!order) return context.json({ error: 'send an order' }, 400)
  const { results } = await context.env.DB.prepare('select id from spaces where user_id = ? and deleted = 0 limit ?')
    .bind(user.id, MOST_IN_ORDER)
    .all<{ id: string }>()
  const owned = new Set(results.map((row) => row.id))
  const listed = order.filter((id) => owned.has(id))
  const rest = results.map((row) => row.id).filter((id) => !listed.includes(id))
  const ids = [...listed, ...rest]
  const statements = chunks(ids.map((id, index) => ({ id, index }))).map((chunk) => {
    const cases = chunk.map((one) => `when ? then ${one.index}`).join(' ')
    return context.env.DB.prepare(
      `update spaces set position = case id ${cases} else position end where user_id = ?`,
    ).bind(...chunk.map((one) => one.id), user.id)
  })
  if (statements.length) await context.env.DB.batch(statements)
  return context.json({ ok: true })
})
spaces.patch('/:id', atLeast('write'), async (context) => {
  const space = spaceOf(context)
  const body = await readBody(context)
  const name = body.text('name', SPACE_NAME_LIMIT)
  const chosen = body.nullableText('icon', LONGEST_PICTURE_ICON)
  const painted = body.nullableText('tint', ID_LIMIT)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (name !== undefined && !space.manages) {
    return context.json({ error: ONLY_THOSE_WHO_MANAGE }, 403)
  }
  const label = name === undefined ? null : spaceName(name)
  if (label === '') return context.json({ error: 'give the space a name' }, 400)
  if (typeof chosen === 'string' && !isIcon(chosen)) return context.json({ error: NOT_AN_ICON }, 400)
  if (typeof painted === 'string' && !isTint(painted)) return context.json({ error: NOT_A_TINT }, 400)
  const icon = chosen
  const tint = painted
  const written = await context.env.DB.prepare(
    `update spaces set
       name = coalesce(?1, name),
       icon = case when ?2 then ?3 else icon end,
       tint = case when (case when ?2 then ?3 else icon end) is null then null
                   when ?4 then ?5 else tint end,
       updated_at = ?6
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
            blog_note = null, updated_at = ?
      where id = ?`,
  )
    .bind(at, at, space.id)
    .run()
  if (space.blog_domain) await releaseDomain(context.env, space.blog_domain)
  await spaceEnded(context.env, space.id)
  return context.json({ ok: true })
})
spaces.route('/', published)
spaces.route('/', answers)
spaces.route('/', bookmarks)
spaces.route('/', folderIcons)
spaces.route('/', spaceArranged)
spaces.route('/', spaceGraph)
spaces.route('/', spaceSort)
spaces.route('/', spaceVault)
spaces.route('/', spaceExcluded)
spaces.route('/', spaceArchived)
spaces.route('/', spaceFiles)
spaces.route('/', share)
