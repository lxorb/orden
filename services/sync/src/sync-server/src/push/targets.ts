import { Hono } from 'hono'
import { readBody } from '../body'
import { tokenIn } from '../said'
import { newId, now, sha256 } from '../crypto'
import type { Env, Variables } from '../types'
import { configured, PUSH_APPS, PUSH_KINDS } from './send'

const LONGEST_TOKEN = 2048
const LONGEST_ZONE = 64
const MOST_TARGETS = 20
function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}
export const push = new Hono<{ Bindings: Env; Variables: Variables }>()
push.get('/key', (context) => context.json(configured(context.env)))
push.post('/targets', async (context) => {
  const user = context.get('user')
  const body = await readBody(context)
  const kindSaid = body.text('kind', 10)
  const token = body.text('token', LONGEST_TOKEN)
  const zone = body.text('zone', LONGEST_ZONE)
  const device = body.text('device', 100)
  const appSaid = body.text('app', 10) ?? 'orden'
  if (body.problem) return context.json({ error: body.problem }, 400)
  const kind = PUSH_KINDS.find((one) => one === kindSaid)
  const app = PUSH_APPS.find((one) => one === appSaid)
  if (!kind || !token || !app || (zone !== undefined && !isZone(zone))) {
    return context.json({ error: 'not a push target' }, 400)
  }
  const session = await sha256(tokenIn(context.req.header('authorization')) ?? '')
  const row = await context.env.DB.prepare(
    `insert into push_targets (id, user_id, device_id, kind, token, zone, created_at, session_hash, app)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict (user_id, token) do update
       set kind = excluded.kind, zone = excluded.zone, device_id = excluded.device_id,
           created_at = excluded.created_at, failed_at = null,
           session_hash = excluded.session_hash, app = excluded.app
     returning id`,
  )
    .bind(newId(), user.id, device ?? null, kind, token, zone ?? null, now(), session, app)
    .first<{ id: string }>()
  await context.env.DB.prepare(
    `delete from push_targets where user_id = ?1 and id not in
       (select id from push_targets where user_id = ?1 order by created_at desc limit ?2)`,
  )
    .bind(user.id, MOST_TARGETS)
    .run()
  return context.json({ id: row?.id })
})
push.delete('/targets/:id', async (context) => {
  const user = context.get('user')
  await context.env.DB.prepare('delete from push_targets where id = ? and user_id = ?')
    .bind(context.req.param('id'), user.id)
    .run()
  return context.json({ ok: true })
})
