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
import { holds, must, refusing, written } from './must'
import { NO_SUCH_ITEM, NO_SUCH_LINK, NOT_A_LINK, TAKEN, TOO_MANY_LINKS } from './refusals'
import { LIVE_ITEM } from './rows'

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
  const done = await written(
    context,
    [
      holds(context, vault, 'editor'),
      must(refusing(context, NO_SUCH_ITEM, 404), `exists (${LIVE_ITEM})`, vault, item),
      must(refusing(context, TAKEN), 'not exists (select 1 from pass_links where id = ?)', id),
      must(
        refusing(context, TOO_MANY_LINKS),
        `(select count(*) from pass_links
           where user_id = ? and body <> '' and expires_at > ? and not (${USED_UP})) < ?`,
        user.id,
        at,
        MOST_LINKS,
      ),
    ],
    [
      context.env.DB.prepare(
        `insert into pass_links (id, user_id, vault_id, item_id, body, expires_at, max_views, views, created_at)
         values (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      ).bind(id, user.id, vault, item, body, expires, views, at),
    ],
  )
  if (done instanceof Response) return done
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
