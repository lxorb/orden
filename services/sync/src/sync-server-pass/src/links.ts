import {
  isCount,
  isPassId,
  isSealed,
  type LinkRow,
  LONGEST_LINK,
  MOST_ITEM_BYTES,
  MOST_LINK_VIEWS,
  MOST_LINKS,
} from '@orden/pass/wire'
import { Hono } from 'hono'
import { type App, type Env, NOT_AN_OBJECT, now, objectBody } from '../../sync-server/src/api'
import { holdsSql, vaultFor } from './access'
import { itemOf } from './items'
import { NO_SUCH_ITEM, NO_SUCH_LINK, NOT_A_LINK, TAKEN, TOO_MANY_LINKS } from './refusals'

export const links = new Hono<App>()
const USED_UP = 'max_views is not null and views >= max_views'
function viewsIn(value: unknown): number | null | undefined {
  if (value === null) return null
  return isCount(value) && value >= 1 && value <= MOST_LINK_VIEWS ? value : undefined
}
links.post('/links', async (context) => {
  const user = context.get('user')
  const sent = await objectBody(context)
  if (!sent) return context.json({ error: NOT_AN_OBJECT }, 400)
  const { id, vault, item, body, expires } = sent
  const views = viewsIn(sent.views)
  const at = now()
  if (
    !isPassId(id) ||
    !isPassId(vault) ||
    !isPassId(item) ||
    !isSealed(body, MOST_ITEM_BYTES) ||
    !isCount(expires) ||
    expires <= at ||
    expires > at + LONGEST_LINK ||
    views === undefined
  )
    return context.json({ error: NOT_A_LINK }, 400)
  const held = await vaultFor(context, vault, 'editor')
  if (held instanceof Response) return held
  const target = await itemOf(context.env, vault, item)
  if (target?.deleted !== false) return context.json({ error: NO_SUCH_ITEM }, 404)
  const written = await context.env.DB.prepare(
    `insert into pass_links
       (id, user_id, vault_id, item_id, body, expires_at, max_views, views, created_at)
     select ?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8
      where (select count(*) from pass_links
              where user_id = ?2 and body <> '' and expires_at > ?8 and not (${USED_UP})) < ?9
        and exists (select 1 from pass_items
                     where vault_id = ?3 and id = ?4 and deleted_at is null)
        and ${holdsSql('?3', '?10', 'editor')}
     on conflict(id) do nothing`,
  )
    .bind(id, user.id, vault, item, body, expires, views, at, MOST_LINKS, user.email)
    .run()
  if (!written.meta.changes) {
    const taken = await context.env.DB.prepare('select 1 as one from pass_links where id = ?').bind(id).first()
    if (taken) return context.json({ error: TAKEN }, 409)
    const after = await vaultFor(context, vault, 'editor')
    if (after instanceof Response) return after
    const still = await itemOf(context.env, vault, item)
    if (still?.deleted !== false) return context.json({ error: NO_SUCH_ITEM }, 404)
    return context.json({ error: TOO_MANY_LINKS }, 409)
  }
  const link: LinkRow = { id, vault, item, expires, views, seen: 0, created: at }
  return context.json({ link })
})
links.get('/links', async (context) => {
  const user = context.get('user')
  const { results } = await context.env.DB.prepare(
    `select id, vault_id as vault, item_id as item, expires_at as expires, max_views as views, views as seen,
            created_at as created
       from pass_links where user_id = ? order by created_at desc`,
  )
    .bind(user.id)
    .all<LinkRow>()
  return context.json({ links: results })
})
links.delete('/links/:id', async (context) => {
  const user = context.get('user')
  const gone = await context.env.DB.prepare('delete from pass_links where id = ? and user_id = ?')
    .bind(context.req.param('id'), user.id)
    .run()
  if (!gone.meta.changes) return context.json({ error: NO_SUCH_LINK }, 404)
  return context.json({ ok: true })
})
links.delete('/links', async (context) => {
  const user = context.get('user')
  if (context.req.query('expired') !== '1') return context.json({ error: NOT_A_LINK }, 400)
  const gone = await context.env.DB.prepare(
    `delete from pass_links where user_id = ? and (expires_at <= ? or (${USED_UP}))`,
  )
    .bind(user.id, now())
    .run()
  return context.json({ deleted: gone.meta.changes })
})
export async function sweepPassLinks(env: Env, at: number): Promise<void> {
  await env.DB.prepare(`update pass_links set body = '' where body <> '' and (expires_at <= ? or (${USED_UP}))`)
    .bind(at)
    .run()
}
