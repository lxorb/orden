import { Hono } from 'hono'
import type { App } from '../../sync-server/src/api'
import { reportOf } from '../../sync-server-chats/src/api'
import { adminOnly } from './machines/admin'

export const syncAdmin = new Hono<App>()
syncAdmin.use('*', adminOnly)
syncAdmin.get('/chat-reports/:id', async (context) => {
  const report = await reportOf(context.env, context.req.param('id'))
  return report ? context.json(report) : context.json({ error: 'no such report' }, 404)
})
