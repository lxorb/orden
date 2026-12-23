import { type Context, Hono } from 'hono'
import { type App, readBody, sessionIn } from '../../sync-server/src/api'
import {
  accountBy,
  minimum,
  move,
  NEEDS_MIN,
  standing,
  everyoneBack,
  isMode,
  rolloutView,
  setRollout,
  type Account,
  type Standing,
} from '../../sync-server-engine/src/api'
import { adminOnly } from './machines/admin'

function view(account: Account, min: string, judged: Standing) {
  return { email: account.email, version: account.version, min, ...judged }
}
export const syncAdmin = new Hono<App>()
syncAdmin.use('*', adminOnly)
const judge = async (context: Context<App>, account: Account, min: string, allow: Iterable<string>) =>
  await standing(context.env, account, {
    min,
    allow: new Set(allow),
    asker: await sessionIn(context.req.header('authorization')),
    deviceless: 'hold',
  })
syncAdmin.get('/sync-version', async (context) => {
  const email = context.req.query('email') ?? ''
  const judged = minimum(context.req.query('min'))
  if ('error' in judged) return context.json({ error: judged.error }, 400)
  const account = await accountBy(context.env, 'email', email)
  if (!account) return context.json({ error: 'no such account' }, 404)
  const found = await judge(context, account, judged.min, context.req.queries('allow') ?? [])
  return context.json(view(account, judged.min, found))
})
syncAdmin.post('/sync-version', async (context) => {
  const body = await readBody(context)
  const email = body.text('email', 320)
  const to = body.count('to')
  const given = body.text('min', 40)
  const allowed = body.texts('allow', 50, 100)
  const dry = body.flag('dry') === true
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!email || (to !== 1 && to !== 2)) return context.json({ error: 'email and to (1 or 2)' }, 400)
  if (to === 2 && !given) return context.json({ error: NEEDS_MIN }, 400)
  const judged = minimum(given)
  if ('error' in judged) return context.json({ error: judged.error }, 400)
  const account = await accountBy(context.env, 'email', email)
  if (!account) return context.json({ error: 'no such account' }, 404)
  const found = await judge(context, account, judged.min, allowed ?? [])
  const shown = view(account, judged.min, found)
  if (to === 2 && found.blockers.length > 0) {
    return context.json({ error: 'a device of this account runs an older app', ...shown }, 409)
  }
  if (dry || account.version === to) return context.json({ ...shown, to, changed: false })
  const changed = await move(context.env, account, to, 'admin', judged.min)
  if (!changed) return context.json({ error: 'the account changed meanwhile; ask again' }, 409)
  return context.json({ ...shown, version: to, to, changed })
})
syncAdmin.get('/sync-rollout', async (context) => context.json(await rolloutView(context.env)))
syncAdmin.post('/sync-rollout', async (context) => {
  const body = await readBody(context)
  const mode = body.text('mode', 10)
  const min = body.text('min', 40)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!isMode(mode)) return context.json({ error: 'mode: off, new or all' }, 400)
  const set = await setRollout(context.env, mode, min)
  if ('error' in set) return context.json({ error: set.error }, 400)
  return context.json(await rolloutView(context.env))
})
syncAdmin.post('/sync-rollout/back', async (context) => {
  const body = await readBody(context)
  const everyone = body.flag('everyone')
  const dry = body.flag('dry') === true
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (everyone !== true) return context.json({ error: 'everyone: true' }, 400)
  const moved = await everyoneBack(context.env, dry)
  return context.json({ ...(await rolloutView(context.env)), moved, dry })
})
