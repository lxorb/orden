import { categoryNameOf, MOST_CATEGORIES } from '@orden/chats/wire'
import type { Context } from 'hono'
import {
  among,
  type App,
  type Env,
  guestIsIn,
  newId,
  NO_SUCH_SPACE,
  now,
  objectBody,
  tellHubs,
} from '../../../sync-server/src/api'
import { allows, reachedSpace, refusal } from '../../../sync-server-engine/src/api'

export interface CategoryRow {
  id: string
  space: string
  name: string
  place: number
}
const CATEGORY = 'id, space_id as space, name, place'
const NO_SUCH_CATEGORY = 'no such category'
const CHATS_OFF = 'chats are off in this space'
const TOO_MANY = `a space holds at most ${MOST_CATEGORIES} categories`
const HELD = `with me as (select ?1 as user_id, ?2 as email, ?3 as guest_id),
whole as (
  select sp.id as space_id from me join spaces sp on sp.user_id = me.user_id and sp.deleted = 0 and sp.chats = 1
  union select m.space_id from me join space_members m on m.email = me.email and m.item = ''
    join spaces sp on sp.id = m.space_id and sp.deleted = 0 and sp.chats = 1
  union select g.space_id from me join guest_members g on g.guest_id = me.guest_id and g.item = '' and ${guestIsIn('g')}
    join spaces sp on sp.id = g.space_id and sp.deleted = 0 and sp.chats = 1
)
select c.id as id, c.space_id as space, c.name as name, c.place as place
  from whole w join chat_categories c on c.space_id = w.space_id
 where ?4 is null or c.space_id = ?4
 order by c.place, c.created_at`
export async function categoriesFor(
  env: Env,
  asking: readonly (string | null)[],
  space: string | null,
  named: readonly string[],
): Promise<CategoryRow[]> {
  const { results } = await env.DB.prepare(HELD)
    .bind(...asking, space)
    .all<CategoryRow>()
  const missing = [...new Set(named)].filter((id) => !results.some((one) => one.id === id))
  const more = await among<CategoryRow>(
    env,
    missing,
    `select ${CATEGORY} from chat_categories where id in (select value from json_each(?1))`,
  )
  return [...results, ...more].sort((one, other) => one.place - other.place)
}
const PEOPLE = `select sp.user_id as id from spaces sp where sp.id = ?1
  union select u.id from space_members m join users u on u.email = m.email where m.space_id = ?1
  union select g.guest_id from guest_members g where g.space_id = ?1 and ${guestIsIn('g')}`
export async function toldOfCategories(env: Env, space: string): Promise<void> {
  const { results } = await env.DB.prepare(PEOPLE).bind(space).all<{ id: string }>()
  await tellHubs(
    env,
    results.map((one) => one.id),
    'chats',
    { 'x-orden-space': space },
  ).catch(() => undefined)
}
export async function writable(context: Context<App>, space: string) {
  const reached = await reachedSpace(context.env, context.get('who'), space)
  if (!reached) return { refused: context.json({ error: NO_SUCH_SPACE }, 404) }
  if (!allows(reached.role, 'write')) return { refused: context.json({ error: refusal('write') }, 403) }
  if (reached.chats !== 1) return { refused: context.json({ error: CHATS_OFF }, 403) }
  return { space: reached }
}
async function held(env: Env, id: string): Promise<CategoryRow | null> {
  return await env.DB.prepare(`select ${CATEGORY} from chat_categories where id = ?`).bind(id).first<CategoryRow>()
}
const placeOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e12 ? value : null
export async function makeCategory(context: Context<App>): Promise<Response> {
  const sent = await objectBody(context)
  const name = categoryNameOf(sent?.name)
  if (!sent || typeof sent.space !== 'string' || name === null)
    return context.json({ error: 'a name and a space' }, 400)
  const reached = await writable(context, sent.space)
  if (reached.refused) return reached.refused
  const env = context.env
  const category = await env.DB.prepare(
    `insert into chat_categories (id, space_id, name, place, created_at)
     select ?1, ?2, ?3, coalesce(?4, max(place) + 1, 1), ?5 from chat_categories where space_id = ?2
     having count(*) < ?6
     returning ${CATEGORY}`,
  )
    .bind(`k_${newId().replaceAll('-', '')}`, reached.space.id, name, placeOf(sent.place), now(), MOST_CATEGORIES)
    .first<CategoryRow>()
  if (!category) return context.json({ error: TOO_MANY }, 409)
  await toldOfCategories(env, category.space)
  return context.json({ category }, 201)
}
export async function changeCategory(context: Context<App>): Promise<Response> {
  const env = context.env
  const found = await held(env, context.req.param('category') ?? '')
  if (!found) return context.json({ error: NO_SUCH_CATEGORY }, 404)
  const reached = await writable(context, found.space)
  if (reached.refused) return reached.refused
  const sent = await objectBody(context)
  const name = categoryNameOf(sent?.name)
  const place = placeOf(sent?.place)
  if (!sent || (sent.name !== undefined && name === null) || (sent.place !== undefined && place === null)) {
    return context.json({ error: 'a name or a place' }, 400)
  }
  const category = await env.DB.prepare(
    `update chat_categories set name = coalesce(?, name), place = coalesce(?, place) where id = ? returning ${CATEGORY}`,
  )
    .bind(name, place, found.id)
    .first<CategoryRow>()
  if (!category) return context.json({ error: NO_SUCH_CATEGORY }, 404)
  await toldOfCategories(env, found.space)
  return context.json({ category })
}
export async function dropCategory(context: Context<App>): Promise<Response> {
  const env = context.env
  const found = await held(env, context.req.param('category') ?? '')
  if (!found) return context.body(null, 204)
  const reached = await writable(context, found.space)
  if (reached.refused) return reached.refused
  await env.DB.batch([
    env.DB.prepare('update chats set category_id = null, place = null where category_id = ?').bind(found.id),
    env.DB.prepare('delete from chat_categories where id = ?').bind(found.id),
  ])
  await toldOfCategories(env, found.space)
  return context.body(null, 204)
}
export async function fileChat(
  context: Context<App>,
  chat: { id: string; space: string },
  sent: Record<string, unknown>,
): Promise<Response> {
  const env = context.env
  const reached = await writable(context, chat.space)
  if (reached.refused) return reached.refused
  const category = sent.category
  if (category !== null && typeof category !== 'string') return context.json({ error: 'a category or null' }, 400)
  const place = placeOf(sent.place)
  if ((sent.place ?? null) !== null && place === null) return context.json({ error: 'a place is a number' }, 400)
  const filed = await env.DB.prepare(
    `update chats set category_id = ?1, place = ?2
      where id = ?3
        and (?1 is null or exists (select 1 from chat_categories where id = ?1 and space_id = chats.space_id))`,
  )
    .bind(category, place, chat.id)
    .run()
  if (!filed.meta.changes) return context.json({ error: NO_SUCH_CATEGORY }, 404)
  await toldOfCategories(env, chat.space)
  return context.json({ category, place })
}
