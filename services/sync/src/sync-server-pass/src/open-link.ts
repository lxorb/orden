import type { LinkOpened } from '@orden/pass/wire'
import { type Context, Hono } from 'hono'
import { now, machineOf, within, TRY_IN_AN_HOUR, type Env } from '../../sync-server/src/api'
import { LINK_GONE, NO_SUCH_LINK } from './refusals'

const PRIVATE = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex',
} as const
const OPEN = `id = ? and expires_at > ? and body <> '' and held_at is null
  and (max_views is null or views < max_views)`
export const openLink = new Hono<{ Bindings: Env }>()
function answer(context: Context<{ Bindings: Env }>, body: object, status: 200 | 404 | 410 | 429) {
  return context.json(body, status, PRIVATE)
}
openLink.get('/:id', async (context) => {
  if (!(await within(context.env, 'pass-link', machineOf(context.req)))) {
    return answer(context, { error: TRY_IN_AN_HOUR }, 429)
  }
  const id = context.req.param('id')
  const db = context.env.DB
  const at = now()
  const [found] = await db.batch<LinkOpened>([
    db
      .prepare(`select body, expires_at as expires, max_views - views - 1 as left from pass_links where ${OPEN}`)
      .bind(id, at),
    db
      .prepare(
        `update pass_links set views = views + 1, body = case when views + 1 >= max_views then '' else body end
          where ${OPEN}`,
      )
      .bind(id, at),
  ])
  const opened = found?.results[0]
  if (opened) return answer(context, opened, 200)
  const there = await db.prepare('select 1 as one from pass_links where id = ?').bind(id).first()
  return there ? answer(context, { error: LINK_GONE }, 410) : answer(context, { error: NO_SUCH_LINK }, 404)
})
