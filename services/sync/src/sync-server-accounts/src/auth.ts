import { Hono } from 'hono'
import {
  type App,
  askHub,
  type Basis,
  basis,
  claimGuest,
  type CodeMail,
  codeMessage,
  deviceIn,
  type Env,
  equals,
  forgetEndedTargets,
  guestForToken,
  hooks,
  isEmail,
  machineOf,
  mailCeilings,
  newId,
  NO_SECOND_FACTOR,
  NOT_AN_EMAIL,
  normaliseEmail,
  now,
  randomCode,
  randomToken,
  readBody,
  refusedMail,
  said,
  sendCodeMail,
  type Session,
  sessionIn,
  sha256,
  tokenIn,
  TRY_IN_AN_HOUR,
  type User,
  whileStands,
  type Whoever,
  within,
  WRONG_CODE,
} from '../../sync-server/src/api'
import {
  endingDevices,
  NOT_ERASING,
  ownProfile,
  presentOwnProfile,
  roomsSignedOut,
  startingVersion,
  withFirstSpace,
} from '../../sync-server-engine/src/api'

const CODE_TTL = 10 * 60 * 1000
const RESEND_GAP = 30 * 1000
const MAX_ATTEMPTS = 5
const SESSION_TTL = 90 * 24 * 60 * 60 * 1000
async function userForToken(env: Env, token: string): Promise<User | null> {
  const hash = await sha256(token)
  const row = await env.DB.prepare(
    `select u.id, u.email, u.name, u.created_at, s.last_used_at as seen
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = ? and s.expires_at > ?`,
  )
    .bind(hash, now())
    .first<User & { seen: number | null }>()
  if (!row) return null
  if (!row.seen || now() - row.seen > SEEN_EVERY) {
    await env.DB.prepare('update sessions set last_used_at = ? where token_hash = ?').bind(now(), hash).run()
  }
  return { id: row.id, email: row.email, name: row.name, created_at: row.created_at }
}
const SEEN_EVERY = 60 * 60 * 1000
export async function requireWhoever(env: Env, header: string | undefined): Promise<Whoever | null> {
  const token = tokenIn(header)
  if (!token) return null
  const user = await userForToken(env, token)
  if (user) return { kind: 'user', user }
  const guest = await guestForToken(env, token)
  return guest ? { kind: 'guest', guest } : null
}
export function accountById(env: Env, id: string): Promise<User | null> {
  return env.DB.prepare('select id, email, name, created_at from users where id = ?').bind(id).first<User>()
}
const BY_ADDRESS = `select id, email, name, created_at from users
  where email = ?1 or id = (select user_id from user_addresses where email = ?1)`
async function accountFor(env: Env, address: string): Promise<User> {
  const held = () => env.DB.prepare(BY_ADDRESS).bind(address).first<User>()
  const known = await held()
  if (known) return known
  const user: User = { id: newId(), email: address, name: null, created_at: now() }
  const made = env.DB.prepare(
    'insert into users (id, email, created_at, sync_version, settings) values (?, ?, ?, ?, ?)',
  ).bind(user.id, user.email, user.created_at, await startingVersion(env), JSON.stringify({ setupOwed: true }))
  try {
    await withFirstSpace(env, user.id, made)
    return user
  } catch (error) {
    const sooner = await held()
    if (sooner) return sooner
    throw error
  }
}
async function claimWhatWasGuested(env: Env, user: User, held: string | null): Promise<void> {
  const guest = held ? await guestForToken(env, held) : null
  if (guest) await claimGuest(env, guest.id, user)
}
export async function signingIn(env: Env, address: string, held: string | null = null): Promise<User> {
  const user = await accountFor(env, address)
  await claimWhatWasGuested(env, user, held)
  return user
}
export async function sessionFor(env: Env, verified: Verified, device = ''): Promise<Session | null> {
  const { user } = verified
  const token = randomToken()
  const made = await enter(env, verified, [
    env.DB.prepare(
      'update users set delete_after = null, delete_warned_at = null where id = ? and delete_after is not null',
    ).bind(user.id),
    env.DB.prepare(
      `insert into sessions (token_hash, user_id, created_at, expires_at, id, name, last_used_at)
         values (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(await sha256(token), user.id, now(), now() + SESSION_TTL, newId(), device, now()),
    env.DB.prepare('delete from sessions where expires_at < ?').bind(now()),
  ])
  if (!made) return null
  const profile = await ownProfile(env, user.id)
  return {
    token,
    user: { ...presentUser(user), ...(profile ? presentOwnProfile(profile, Date.now()) : {}) },
    ...(made[0]?.meta.changes ? { deletionCancelled: true as const } : {}),
  }
}
export async function sendCode(
  env: Env,
  address: string,
  machine: string | null = null,
  message: (code: string) => CodeMail = codeMessage,
): Promise<{ ok: true; resendIn: number } | { error: string; status: 400 | 429 | 503; retryAfter: number | null }> {
  if (!isEmail(address)) return { error: NOT_AN_EMAIL, status: 400, retryAfter: null }
  const existing = await env.DB.prepare('select sent_at from login_codes where email = ?')
    .bind(address)
    .first<{ sent_at: number }>()
  if (existing && now() - existing.sent_at < RESEND_GAP) {
    return { ok: true, resendIn: Math.ceil((RESEND_GAP - (now() - existing.sent_at)) / 1000) }
  }
  const ceiling = await mailCeilings(env, address, machine)
  if (ceiling) return ceiling
  const code = randomCode()
  const salt = randomToken()
  await env.DB.prepare('delete from login_codes where expires_at < ?').bind(now()).run()
  await env.DB.prepare(
    `insert into login_codes (email, code_hash, salt, expires_at, attempts, sent_at)
     values (?, ?, ?, ?, 0, ?)
     on conflict(email) do update set
       code_hash = excluded.code_hash,
       salt = excluded.salt,
       expires_at = excluded.expires_at,
       attempts = 0,
       sent_at = excluded.sent_at`,
  )
    .bind(address, await sha256(salt + code), salt, now() + CODE_TTL, now())
    .run()
  if (!(await sendCodeMail(env, address, message(code)))) {
    await env.DB.prepare('update login_codes set sent_at = 0 where email = ?').bind(address).run()
    return { error: 'could not send the mail - try again', status: 503, retryAfter: 5 }
  }
  return { ok: true, resendIn: RESEND_GAP / 1000 }
}
export async function verifyCode(
  env: Env,
  address: string,
  code: string,
  guest: string | null = null,
): Promise<Verified | Refused> {
  const right = await rightCode(env, address, code)
  return 'error' in right ? right : { code: right, user: await signingIn(env, address, guest) }
}
export const EXPIRED: Refused = { error: 'that code has expired - ask for a new one', status: 400 }
export interface Verified {
  readonly user: User
  readonly code: Code
}
export interface Code {
  readonly email: string
  readonly hash: string
}
export async function withCode(
  env: Env,
  { email, hash }: Code,
  on: readonly [Basis, ...Basis[]],
  statements: readonly D1PreparedStatement[],
): Promise<D1Result[] | null> {
  const spent = env.DB.prepare('delete from login_codes where email = ?').bind(email)
  const code = basis('exists (select 1 from login_codes where email = ? and code_hash = ?)', email, hash)
  return await whileStands(env, [code, ...on], [...statements, spent])
}
interface Refused {
  error: string
  status: 400 | 429
}
export async function enter(
  env: Env,
  { user, code }: Verified,
  statements: readonly D1PreparedStatement[],
): Promise<D1Result[] | null> {
  const theirs = basis(
    `exists (select 1 from users where id = ? and ${NOT_ERASING}
       and (email = ? or id = (select user_id from user_addresses where email = ?)))`,
    user.id,
    code.email,
    code.email,
  )
  return await withCode(env, code, [theirs], statements)
}
export async function rightCode(env: Env, address: string, code: string): Promise<Code | Refused> {
  const entered = code.replace(/\D/g, '')
  if (!isEmail(address) || entered.length !== 6) {
    return { error: WRONG_CODE, status: 400 }
  }
  const pending = await env.DB.prepare('select code_hash, salt, expires_at, attempts from login_codes where email = ?')
    .bind(address)
    .first<{ code_hash: string; salt: string; expires_at: number; attempts: number }>()
  if (!pending || pending.expires_at < now()) {
    return EXPIRED
  }
  if (pending.attempts >= MAX_ATTEMPTS) {
    return { error: 'too many tries - ask for a new code', status: 429 }
  }
  if (!(await within(env, 'code-tries', address))) {
    return { error: TRY_IN_AN_HOUR, status: 429 }
  }
  const tried = await env.DB.prepare(
    `update login_codes set attempts = attempts + 1
      where email = ?1 and code_hash = ?2 and attempts < ?3
      returning attempts`,
  )
    .bind(address, pending.code_hash, MAX_ATTEMPTS)
    .first<{ attempts: number }>()
  if (!tried) return { error: 'too many tries - ask for a new code', status: 429 }
  if (!equals(await sha256(pending.salt + entered), pending.code_hash)) {
    return { error: WRONG_CODE, status: 400 }
  }
  return { email: address, hash: pending.code_hash }
}
export const auth = new Hono<App>()
const EMAIL_LIMIT = 320
const CODE_LIMIT = 16
const TOKEN_LIMIT = 128
auth.post('/code', async (context) => {
  const body = await readBody(context)
  const email = body.text('email', EMAIL_LIMIT)
  if (body.problem) return context.json({ error: body.problem }, 400)
  const sent = await sendCode(context.env, normaliseEmail(email ?? ''), machineOf(context.req))
  if ('error' in sent) return refusedMail(context, sent)
  return context.json(sent)
})
auth.post('/verify', async (context) => {
  const body = await readBody(context)
  const email = body.text('email', EMAIL_LIMIT)
  const code = body.text('code', CODE_LIMIT)
  const held = body.text('guest', TOKEN_LIMIT)
  if (body.problem) return context.json({ error: body.problem }, 400)
  const verified = await verifyCode(context.env, normaliseEmail(email ?? ''), code ?? '', held)
  if ('error' in verified) return context.json({ error: verified.error }, verified.status)
  const device = deviceIn(said((name) => context.req.header(name), 'device'))
  const session = await sessionFor(context.env, verified, device)
  return session ? context.json(session) : context.json({ error: EXPIRED.error }, EXPIRED.status)
})
auth.post('/second', (context) => context.json({ error: NO_SECOND_FACTOR }, 410))
export const second = new Hono<App>()
second.get('/', (context) => context.json({ on: false, since: null, codesLeft: 0, possible: false }))
second.all('*', (context) => context.json({ error: NO_SECOND_FACTOR }, 410))
export function forgetExpired(env: Env, at: number): Promise<unknown> {
  return env.DB.prepare('delete from cached where until < ?').bind(at).run()
}
export function presentUser(user: User) {
  return { id: user.id, email: user.email, name: user.name }
}
export const sessions = new Hono<App>()
sessions.get('/', async (context) => {
  const user = context.get('user')
  const mine = await sessionIn(context.req.header('authorization'))
  const { results } = await context.env.DB.prepare(
    `select coalesce(id, '') as id, name, created_at as createdAt, last_used_at as lastUsedAt, token_hash = ?3 as current
       from sessions
      where user_id = ?1 and expires_at > ?2 order by last_used_at desc, created_at desc`,
  )
    .bind(user.id, now(), mine)
    .all<{ current: number }>()
  return context.json({ sessions: results.map((one) => ({ ...one, current: one.current === 1 })) })
})
async function tellSignedOut(env: Env, who: string): Promise<void> {
  await Promise.all([
    roomsSignedOut(env, who),
    askHub(env, who, 'signedout'),
    hooks().machines.machinesSignedOut(env, who),
  ])
}
export const sessionStands = (hash: string, userId: string): Basis =>
  basis('exists (select 1 from sessions where token_hash = ? and user_id = ? and expires_at > ?)', hash, userId, now())
async function endSessions(
  env: Env,
  userId: string,
  which: 'id = ?2' | 'token_hash = ?2' | 'token_hash <> ?2',
  value: string,
  on: readonly [Basis, ...Basis[]],
  along: readonly D1PreparedStatement[] = [],
): Promise<number | null> {
  const devices = endingDevices(env, userId, which, value)
  const done = await whileStands(env, on, [
    ...devices,
    env.DB.prepare(`delete from sessions where user_id = ?1 and ${which}`).bind(userId, value),
    forgetEndedTargets(env, userId),
    ...along,
  ])
  if (!done) return null
  const ended = done[devices.length]?.meta.changes ?? 0
  if (ended) await tellSignedOut(env, userId)
  return ended
}
export async function endEverySession(
  env: Env,
  userId: string,
  on: readonly [Basis, ...Basis[]],
  { except = '', along = [] }: { except?: string; along?: readonly D1PreparedStatement[] } = {},
): Promise<number | null> {
  return await endSessions(env, userId, 'token_hash <> ?2', except, on, [
    env.DB.prepare('delete from oauth_grants where user_id = ?').bind(userId),
    env.DB.prepare('delete from oauth_codes where user_id = ?').bind(userId),
    env.DB.prepare('delete from mcp_tokens where user_id = ? and session_hash is not ?').bind(userId, except),
    ...along,
    env.DB.prepare(
      `delete from login_codes
        where email in (select email from users where id = ?1 union select email from user_addresses where user_id = ?1)`,
    ).bind(userId),
  ])
}
sessions.delete('/:id', async (context) => {
  const { id } = context.get('user')
  const mine = sessionStands(await sessionIn(context.req.header('authorization')), id)
  const ended = await endSessions(context.env, id, 'id = ?2', context.req.param('id'), [mine])
  return context.json({ ok: !!ended })
})
sessions.delete('/', async (context) => {
  const except = await sessionIn(context.req.header('authorization'))
  const { id } = context.get('user')
  const ended = await endEverySession(context.env, id, [sessionStands(except, id)], { except })
  return context.json({ ended: ended ?? 0 })
})
async function endSession(env: Env, hash: string): Promise<void> {
  const held = await env.DB.prepare('select user_id from sessions where token_hash = ?')
    .bind(hash)
    .first<{ user_id: string }>()
  if (held)
    await endSessions(env, held.user_id, 'token_hash = ?2', hash, [
      basis('exists (select 1 from sessions where token_hash = ?)', hash),
    ])
  const guest = await env.DB.prepare('delete from guest_sessions where token_hash = ? returning guest_id')
    .bind(hash)
    .first<{ guest_id: string }>()
  if (guest) await tellSignedOut(env, guest.guest_id)
}
auth.post('/signout', async (context) => {
  const token = tokenIn(context.req.header('authorization'))
  if (token) await endSession(context.env, await sha256(token))
  return context.json({ ok: true })
})
auth.post('/signout/:session{[a-f0-9]{64}}', async (context) => {
  await endSession(context.env, context.req.param('session'))
  return context.json({ ok: true })
})
