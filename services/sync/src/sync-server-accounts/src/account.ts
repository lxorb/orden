import { Hono } from 'hono'
import {
  A_DAY,
  type App,
  cachedStands,
  cachedValue,
  cacheRow,
  type Env,
  leavingMessage,
  leavingSetMessage,
  leavingSoonMessage,
  type Letter,
  machineOf,
  mailCeilings,
  note,
  now,
  randomToken,
  readBody,
  refusedMail,
  sendLetter,
  sessionIn,
  sha256,
  TOOK_TOO_LONG,
  TRY_IN_AN_HOUR,
  type User,
  within,
  withLetter,
} from '../../sync-server/src/api'
import { eraseAccount } from '../../sync-server-engine/src/api'
import { addresses } from './addresses'
import { endEverySession, rightCode, sendCode, sessionStands, withCode } from './auth'

const TICKETS = 'leaving'
const TICKET_FOR = 5 * 60 * 1000
const LEFT = 'left'
export const KEPT_FOR = 30 * A_DAY
const WARNED_BEFORE = 3 * A_DAY
const GONE_AT_ONCE = 10
const WARNED_AT_ONCE = 50
function dayOf(at: number): string {
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}
function leavingLetter(
  kind: 'leaving' | 'leaving-soon',
  user: Pick<User, 'id' | 'email'>,
  at: number,
  said: typeof leavingSetMessage,
): Letter {
  const which = `${user.id}/${at}`
  return { key: `${kind}/${which}`, to: user.email, message: said(dayOf(at)), about: ['leaving', which] }
}
export async function sweepLeaving(env: Env, at: number): Promise<void> {
  const { results: due } = await env.DB.prepare(
    `select id, email, name, created_at from users
      where delete_after is not null and delete_after <= ? order by delete_after limit ?`,
  )
    .bind(at, GONE_AT_ONCE)
    .all<User>()
  for (const user of due) {
    try {
      await eraseAccount(env, user, at)
    } catch (error) {
      note('leaving', error, null)
    }
  }
  const { results: soon } = await env.DB.prepare(
    `select id, email, delete_after from users
      where delete_after > ?1 and delete_after <= ?2 and delete_warned_at is null
      order by delete_after limit ?3`,
  )
    .bind(at, at + WARNED_BEFORE, WARNED_AT_ONCE)
    .all<{ id: string; email: string; delete_after: number }>()
  for (const one of soon) {
    const letter = leavingLetter('leaving-soon', one, one.delete_after, leavingSoonMessage)
    const warned = env.DB.prepare(
      'update users set delete_warned_at = ? where id = ? and delete_after = ? and delete_warned_at is null',
    ).bind(at, one.id, one.delete_after)
    try {
      if (await mailCeilings(env, one.email, null)) continue
      await env.DB.batch(withLetter(env, warned, letter))
      await sendLetter(env, letter)
    } catch (error) {
      note('leaving', error, null)
    }
  }
}
export const account = new Hono<App>()
account.route('/addresses', addresses)
account.post('/delete/code', async (context) => {
  const user = context.get('user')
  if (!(await within(context.env, 'leaving', user.id))) {
    return context.json({ error: TRY_IN_AN_HOUR }, 429)
  }
  const sent = await sendCode(context.env, user.email, machineOf(context.req), leavingMessage)
  if ('error' in sent) return refusedMail(context, sent)
  return context.json({
    resendIn: sent.resendIn,
    keptDays: KEPT_FOR / A_DAY,
  })
})
account.post('/delete/verify', async (context) => {
  const user = context.get('user')
  const body = await readBody(context)
  const code = body.text('code', 16)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!(await within(context.env, 'leaving', user.id))) {
    return context.json({ error: TRY_IN_AN_HOUR }, 429)
  }
  const right = await rightCode(context.env, user.email, code ?? '')
  if ('error' in right) return context.json({ error: right.error }, right.status)
  const ticket = randomToken()
  const row = cacheRow(context.env, TICKETS, await sha256(ticket), user.id, TICKET_FOR)
  const mine = sessionStands(await sessionIn(context.req.header('authorization')), user.id)
  if (!(await withCode(context.env, right, [mine], [row]))) return context.json({ error: TOOK_TOO_LONG }, 400)
  return context.json({ ticket })
})
account.delete('/', async (context) => {
  const user = context.get('user')
  const body = await readBody(context)
  const ticket = body.text('ticket', 128)
  if (body.problem) return context.json({ error: body.problem }, 400)
  const key = await sha256(ticket ?? '')
  const deleteAfter = now() + KEPT_FOR
  const letter = leavingLetter('leaving', user, deleteAfter, leavingSetMessage)
  const set = context.env.DB.prepare('update users set delete_after = ?, delete_warned_at = null where id = ?').bind(
    deleteAfter,
    user.id,
  )
  const along = [
    ...withLetter(context.env, set, letter),
    cacheRow(context.env, LEFT, key, String(deleteAfter), A_DAY),
    context.env.DB.prepare('delete from cached where scope = ? and value = ?').bind(TICKETS, user.id),
  ]
  const mine = sessionStands(await sessionIn(context.req.header('authorization')), user.id)
  const on = [cachedStands(TICKETS, key, user.id), mine] as const
  if ((await endEverySession(context.env, user.id, on, { along })) === null) {
    return context.json({ error: TOOK_TOO_LONG }, 400)
  }
  await sendLetter(context.env, letter)
  return context.json({ ok: true, deleteAfter })
})
export const left = new Hono<App>()
left.post('/', async (context) => {
  const body = await readBody(context)
  const ticket = body.text('ticket', 128)
  if (body.problem || !ticket) return context.json({ error: body.problem ?? 'no ticket' }, 400)
  const gone = await cachedValue(context.env, LEFT, await sha256(ticket))
  const deleteAfter = Number(gone)
  return context.json({ gone: gone !== null, ...(deleteAfter > 0 ? { deleteAfter } : {}) })
})
