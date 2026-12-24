import { type Context, Hono } from 'hono'
import {
  addressMessage,
  addressMovedMessage,
  type App,
  type Basis,
  basis,
  cachedStands,
  cachedValue,
  cacheRow,
  type Env,
  escape,
  isEmail,
  type Letter,
  machineOf,
  movedAddress,
  normaliseEmail,
  NOT_AN_EMAIL,
  now,
  randomToken,
  readBody,
  refusedMail,
  sendLetter,
  sessionIn,
  sha256,
  TOKEN,
  TRY_IN_AN_HOUR,
  type User,
  whileStands,
  within,
  withLetter,
} from '../../sync-server/src/api'
import { accountById, type Code, endEverySession, rightCode, sendCode, sessionStands, withCode } from './auth'

const TAKEN = 'that address belongs to another account'
const YOURS = 'that address is already yours'
const LONGEST_ADDRESS = 254
const UNDO = 'address-undo'
const UNDO_FOR = 7 * 24 * 60 * 60 * 1000
const MOVED_ON = 'your addresses were changed meanwhile, look at them again'
const taken = (error: unknown): boolean => /address taken|UNIQUE constraint failed/.test(String(error))
async function secondOf(env: Env, userId: string): Promise<string | null> {
  const held = await env.DB.prepare('select email from user_addresses where user_id = ?')
    .bind(userId)
    .first<{ email: string }>()
  return held?.email ?? null
}
async function takenBy(env: Env, email: string, userId: string): Promise<boolean> {
  const held = await env.DB.prepare(
    `select 1 as one from users where email = ?1 and id <> ?2
     union all
     select 1 from user_addresses where email = ?1 and user_id <> ?2
     limit 1`,
  )
    .bind(email, userId)
    .first()
  return !!held
}
async function shown(env: Env, userId: string) {
  return { email: (await accountById(env, userId))?.email ?? '', second: await secondOf(env, userId) }
}
function secondRow(env: Env, userId: string, email: string) {
  return env.DB.prepare('insert into user_addresses (email, user_id, created_at) values (?, ?, ?)').bind(
    email,
    userId,
    now(),
  )
}
const addressesStand = (userId: string, email: string, second: string | null): Basis =>
  basis(
    `exists (select 1 from users where id = ? and email = ?)
       and (select email from user_addresses where user_id = ?) is ?`,
    userId,
    email,
    userId,
    second,
  )
interface Addresses {
  email: string
  second: string | null
}
function signingInWith(env: Env, userId: string, from: string, to: Addresses): D1PreparedStatement[] {
  const joining = new Set([from, ...(to.second ? [to.second] : [])])
  joining.delete(to.email)
  return [
    env.DB.prepare('delete from user_addresses where user_id = ?').bind(userId),
    env.DB.prepare('update users set email = ? where id = ?').bind(to.email, userId),
    ...(to.second ? [secondRow(env, userId, to.second)] : []),
    ...[...joining].flatMap((address) => movedAddress(env, address, to.email)),
  ]
}
async function changed(
  env: Env,
  user: User,
  mine: Basis,
  second: string | null,
  to: Addresses,
  code?: Code,
): Promise<boolean> {
  const hash = await sha256(randomToken())
  const added = to.email === user.email ? to.second : null
  const signsIn = added
    ? `${added} as well as this address`
    : to.email === user.email
      ? `this address only, no longer with ${second}`
      : `${to.email} instead of this address`
  const letter: Letter = {
    key: `address/${hash}`,
    to: user.email,
    message: addressMovedMessage(signsIn, `${env.APP_ORIGIN}/v1/account/undo/${TOKEN}`),
    about: ['undo', hash],
  }
  const undo = [user.id, user.email, added ?? to.email, second ?? ''].join(':')
  const change = [
    ...signingInWith(env, user.id, user.email, to),
    ...withLetter(env, cacheRow(env, UNDO, hash, undo, UNDO_FOR), letter),
  ]
  const on = [mine, addressesStand(user.id, user.email, second)] as const
  if (!(await (code ? withCode(env, code, on, change) : whileStands(env, on, change)))) return false
  await sendLetter(env, letter)
  return true
}
async function moved(context: Context<App>, second: string | null, to: Addresses, code?: Code): Promise<Response> {
  const user = context.get('user')
  try {
    const mine = sessionStands(await sessionIn(context.req.header('authorization')), user.id)
    if (!(await changed(context.env, user, mine, second, to, code))) return context.json({ error: MOVED_ON }, 409)
  } catch (error) {
    if (!taken(error)) throw error
    return context.json({ error: TAKEN }, 409)
  }
  return context.json(await shown(context.env, user.id))
}
export const addresses = new Hono<App>()
addresses.get('/', async (context) => {
  return context.json(await shown(context.env, context.get('user').id))
})
addresses.post('/code', async (context) => {
  const user = context.get('user')
  const env = context.env
  const body = await readBody(context)
  const email = normaliseEmail(body.text('email', LONGEST_ADDRESS) ?? '')
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!isEmail(email)) return context.json({ error: NOT_AN_EMAIL }, 400)
  if (email === user.email || email === (await secondOf(env, user.id))) {
    return context.json({ error: YOURS }, 409)
  }
  if (await takenBy(env, email, user.id)) return context.json({ error: TAKEN }, 409)
  if (!(await within(env, 'address-code', user.id))) {
    return context.json({ error: TRY_IN_AN_HOUR }, 429)
  }
  const sent = await sendCode(env, email, machineOf(context.req), addressMessage)
  if ('error' in sent) return refusedMail(context, sent)
  return context.json({ resendIn: sent.resendIn })
})
addresses.post('/', async (context) => {
  const user = context.get('user')
  const env = context.env
  const body = await readBody(context)
  const email = normaliseEmail(body.text('email', LONGEST_ADDRESS) ?? '')
  const code = body.text('code', 16) ?? ''
  const as = body.text('as', 16)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!isEmail(email)) return context.json({ error: NOT_AN_EMAIL }, 400)
  if (as !== 'primary' && as !== 'second') {
    return context.json({ error: 'say primary or second' }, 400)
  }
  if (email === user.email) return context.json({ error: YOURS }, 409)
  const right = await rightCode(env, email, code)
  if ('error' in right) return context.json({ error: right.error }, right.status)
  const second = await secondOf(env, user.id)
  const to =
    as === 'second' ? { email: user.email, second: email } : { email, second: second === email ? null : second }
  return await moved(context, second, to, right)
})
addresses.post('/second/primary', async (context) => {
  const user = context.get('user')
  const second = await secondOf(context.env, user.id)
  if (!second) return context.json({ error: 'there is no second address' }, 404)
  return await moved(context, second, { email: second, second: user.email })
})
addresses.delete('/second', async (context) => {
  const user = context.get('user')
  const second = await secondOf(context.env, user.id)
  if (second) return await moved(context, second, { email: user.email, second: null })
  return context.json(await shown(context.env, user.id))
})
export const addressUndo = new Hono<{ Bindings: Env }>()
const EXPIRED = 'This link has expired or was already used.'
function page(said: string, form = false): string {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Orden</title>
<body style="font-family:ui-sans-serif,system-ui,sans-serif;font-size:15px;color:#1a1d23;max-width:32rem;margin:4rem auto;padding:0 16px">
<p>${escape(said)}</p>${
    form
      ? '<form method="post"><button style="padding:10px 18px;border-radius:9px;border:none;background:#5b4be0;color:#fff;font-weight:600">Put my address back</button></form>'
      : ''
  }</body>`
}
async function undoFor(env: Env, token: string) {
  const key = await sha256(token)
  const said = (await cachedValue(env, UNDO, key)) ?? ''
  const [userId, was, to, second] = said.split(':')
  return userId && was && to ? { userId, was, to, second, key, stands: cachedStands(UNDO, key, said) } : null
}
function undoSpent(env: Env, userId: string, key: string): D1PreparedStatement {
  return env.DB.prepare(
    `delete from cached where scope = ?1 and instr(value, ?2) = 1
       and until >= (select until from cached where scope = ?1 and key = ?3)`,
  ).bind(UNDO, `${userId}:`, key)
}
addressUndo.get('/:token', async (context) => {
  const undo = await undoFor(context.env, context.req.param('token'))
  return context.html(
    undo
      ? page(
          `Your Orden account goes back to signing in with ${[undo.was, undo.second].filter(Boolean).join(' and ')}.`,
          true,
        )
      : page(EXPIRED),
    undo ? 200 : 404,
    { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
  )
})
addressUndo.post('/:token', async (context) => {
  const env = context.env
  const token = context.req.param('token')
  const undo = await undoFor(env, token)
  if (!undo) return context.html(page(EXPIRED), 404)
  const { userId, was: email } = undo
  const from = (await accountById(env, userId))?.email
  if (!from) return context.html(page(EXPIRED), 404)
  const held = await secondOf(env, userId)
  const second = undo.second && !(await takenBy(env, undo.second, userId)) ? undo.second : null
  try {
    const done = await endEverySession(env, userId, [undo.stands, addressesStand(userId, from, held)], {
      along: [...signingInWith(env, userId, from, { email, second }), undoSpent(env, userId, undo.key)],
    })
    if (done === null) return context.html(page('Your addresses just changed. Try again.'), 409)
  } catch (error) {
    if (!taken(error)) throw error
    return context.html(page(`${email} belongs to another account now.`), 409)
  }
  return context.html(page(`Your Orden account signs in with ${undo.was} again. Every device was signed out.`))
})
