import { categoryNameOf, MOST_CATEGORIES } from '@orden/chats/wire'
import type { Context } from 'hono'
import { newId, now, NO_SUCH_SPACE, tellHubs, type Env, type Variables } from '../../../sync-server/src/api'
import { allows, reachedSpace, refusal } from '../../../sync-server-engine/src/api'

interface App {
  Bindings: Env
  Variables: Variables
}
export interface CategoryRow {
  id: string
  space: string
  name: string
  place: number
}
export const NO_SUCH_CATEGORY = 'no such category'
export const CHATS_OFF = 'chats are off in this space'
const TOO_MANY = `a space holds at most ${MOST_CATEGORIES} categories`
const HELD = `with me as (select ?1 as user_id, ?2 as email, ?3 as guest_id),
whole as (
  select sp.id as space_id from me join spaces sp on sp.user_id = me.user_id and sp.deleted = 0 and sp.chats = 1
  union select m.space_id from me join space_members m on m.email = me.email and m.item = ''
    join spaces sp on sp.id = m.space_id and sp.deleted = 0 and sp.chats = 1
  union select g.space_id from me join guest_members g on g.guest_id = me.guest_id and g.item = ''
    and g.joined_at is not null join spaces sp on sp.id = g.space_id and sp.deleted = 0 and sp.chats = 1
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
  if (!missing.length) return results
  const { results: more } = await env.DB.prepare(
    `select id, space_id as space, name, place from chat_categories where id in (${missing.map(() => '?').join(', ')})`,
  )
    .bind(...missing)
    .all<CategoryRow>()
  return [...results, ...more].sort((one, other) => one.place - other.place)
}
const PEOPLE = `select sp.user_id as id from spaces sp where sp.id = ?1
  union select u.id from space_members m join users u on u.email = m.email where m.space_id = ?1
  union select g.guest_id from guest_members g where g.space_id = ?1 and g.joined_at is not null`
export async function toldOfCategories(env: Env, space: string): Promise<void> {
  const { results } = await env.DB.prepare(PEOPLE).bind(space).all<{ id: string }>()
  await tellHubs(
    env,
    results.map((one) => one.id),
    'chats',
    { 'x-orden-space': space },
  ).catch(() => undefined)
}
async function writable(context: Context<App>, space: string) {
  const reached = await reachedSpace(context.env, context.get('who'), space)
  if (!reached) return { refused: context.json({ error: NO_SUCH_SPACE }, 404) }
  if (!allows(reached.role, 'write')) return { refused: context.json({ error: refusal('write') }, 403) }
  if (reached.chats !== 1) return { refused: context.json({ error: CHATS_OFF }, 403) }
  return { space: reached.id }
}
async function held(env: Env, id: string): Promise<CategoryRow | null> {
  return await env.DB.prepare('select id, space_id as space, name, place from chat_categories where id = ?')
    .bind(id)
    .first<CategoryRow>()
}
const placeOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e12 ? value : null
export async function makeCategory(context: Context<App>): Promise<Response> {
  const sent = (await context.req.json().catch(() => null)) as Record<string, unknown> | null
  const name = categoryNameOf(sent?.name)
  if (!sent || typeof sent.space !== 'string' || name === null)
    return context.json({ error: 'a name and a space' }, 400)
  const reached = await writable(context, sent.space)
  if (reached.refused) return reached.refused
  const env = context.env
  const counted = await env.DB.prepare(
    'select count(*) as many, coalesce(max(place), 0) as last from chat_categories where space_id = ?',
  )
    .bind(reached.space)
    .first<{ many: number; last: number }>()
  if ((counted?.many ?? 0) >= MOST_CATEGORIES) return context.json({ error: TOO_MANY }, 409)
  const category: CategoryRow = {
    id: `k_${newId().replaceAll('-', '')}`,
    space: reached.space,
    name,
    place: placeOf(sent.place) ?? (counted?.last ?? 0) + 1,
  }
  await env.DB.prepare('insert into chat_categories (id, space_id, name, place, created_at) values (?, ?, ?, ?, ?)')
    .bind(category.id, category.space, category.name, category.place, now())
    .run()
  await toldOfCategories(env, category.space)
  return context.json({ category }, 201)
}
export async function changeCategory(context: Context<App>): Promise<Response> {
  const env = context.env
  const found = await held(env, context.req.param('category') ?? '')
  if (!found) return context.json({ error: NO_SUCH_CATEGORY }, 404)
  const reached = await writable(context, found.space)
  if (reached.refused) return reached.refused
  const sent = (await context.req.json().catch(() => null)) as Record<string, unknown> | null
  const name = sent?.name === undefined ? found.name : categoryNameOf(sent.name)
  const place = sent?.place === undefined ? found.place : placeOf(sent.place)
  if (!sent || name === null || place === null) return context.json({ error: 'a name or a place' }, 400)
  await env.DB.prepare('update chat_categories set name = ?, place = ? where id = ?').bind(name, place, found.id).run()
  await toldOfCategories(env, found.space)
  return context.json({ category: { ...found, name, place } })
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
  if (category !== null) {
    const found = await held(env, category)
    if (found?.space !== chat.space) return context.json({ error: NO_SUCH_CATEGORY }, 404)
  }
  const place = sent.place === undefined || sent.place === null ? null : placeOf(sent.place)
  if (sent.place !== undefined && sent.place !== null && place === null) {
    return context.json({ error: 'a place is a number' }, 400)
  }
  await env.DB.prepare('update chats set category_id = ?, place = ? where id = ?').bind(category, place, chat.id).run()
  await toldOfCategories(env, chat.space)
  return context.json({ category, place })
}
