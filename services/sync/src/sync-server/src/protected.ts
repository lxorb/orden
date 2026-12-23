import { Hono } from 'hono'
import { isObject, objectBody, objectIn } from './body'
import { byteLength } from './crypto'
import { NOT_AN_OBJECT } from './refused'
import { LONGEST_PATH, lockable } from './paths'
import type { App, Env, Whoever } from './types'

type Way = 'password' | 'device'
interface Password {
  n: number
  r: number
  p: number
  salt: string
  hash: string
  at: number
}
interface Protected {
  password: Password | null
  spaces: Record<string, Record<string, Way>>
}
const MOST_PER_SPACE = 2000
const MOST_SPACES = 200
const MOST_BYTES = 256 * 1024
const SPACE_ID = /^[A-Za-z0-9_-]{1,64}$/
const BASE64 = /^[A-Za-z0-9+/=]{4,128}$/
const isWay = (value: unknown): value is Way => value === 'password' || value === 'device'
const whole = (value: unknown, most: number): value is number =>
  Number.isInteger(value) && (value as number) > 0 && (value as number) <= most
function passwordOf(value: unknown): Password | null {
  if (!isObject(value)) return null
  const { n, r, p, salt, hash, at } = value
  if (!whole(n, 1 << 20) || (n & (n - 1)) !== 0 || !whole(r, 32) || !whole(p, 16)) return null
  if (typeof salt !== 'string' || !BASE64.test(salt)) return null
  if (typeof hash !== 'string' || !BASE64.test(hash)) return null
  if (!whole(at, Number.MAX_SAFE_INTEGER)) return null
  return { n, r, p, salt, hash, at }
}
const fitted = (key: string) => (key.length > LONGEST_PATH ? key.slice(0, LONGEST_PATH).replace(/\/?[^/]*$/, '') : key)
function waysOf(value: unknown): Record<string, Way> {
  const out: Record<string, Way> = {}
  for (const [given, way] of Object.entries(isObject(value) ? value : {})) {
    const key = fitted(given)
    const path = key === '' || (key.length <= LONGEST_PATH && lockable(key))
    if (path && isWay(way)) out[key] = way
  }
  return out
}
function readProtected(raw: string | null | undefined): Protected {
  const held = objectIn(raw) ?? {}
  const spaces: Record<string, Record<string, Way>> = {}
  for (const [id, ways] of Object.entries(isObject(held.spaces) ? held.spaces : {})) {
    const kept = waysOf(ways)
    if (SPACE_ID.test(id) && Object.keys(kept).length) spaces[id] = kept
  }
  return { password: passwordOf(held.password), spaces }
}
async function rawFor(env: Env, userId: string): Promise<string | null> {
  const row = await env.DB.prepare('select protected from users where id = ?')
    .bind(userId)
    .first<{ protected: string | null }>()
  return row?.protected ?? null
}
async function protectedFor(env: Env, userId: string): Promise<Protected> {
  return readProtected(await rawFor(env, userId))
}
function folded(path: string): string {
  let out = ''
  for (const one of path.normalize('NFC')) {
    const upper = one.toUpperCase()
    const lower = upper.toLowerCase()
    out += Array.from(upper).length !== 1 ? one : Array.from(lower).length === 1 ? lower : upper
  }
  return out
}
function covers(ways: Record<string, Way> | undefined, path: string): boolean {
  if (!ways) return false
  const asked = folded(path)
  return Object.keys(ways).some((key) => {
    const held = folded(key)
    return held === '' || asked === held || asked.startsWith(`${held}/`)
  })
}
export type Shut = (spaceId: string, path: string) => boolean
export const PROTECTED = (path: string) => `${path} is protected. The reader can open it in Orden; an agent cannot.`
export async function shutFor(env: Env, userId: string): Promise<Shut> {
  const held = await protectedFor(env, userId)
  return (spaceId, path) => covers(held.spaces[spaceId], path)
}
export const KEPT_FROM_TOKENS = 'This space keeps notes from agents, so a token cannot reach it.'
export async function programKeptFrom(env: Env, who: Whoever & { program?: true }, spaceId: string): Promise<boolean> {
  if (who.kind !== 'user' || !who.program) return false
  const { spaces } = await protectedFor(env, who.user.id)
  return Object.keys(spaces[spaceId] ?? {}).length > 0
}
export async function programShut(env: Env, who: Whoever & { program?: true }): Promise<Shut | null> {
  return who.kind === 'user' && who.program ? await shutFor(env, who.user.id) : null
}
const TOO_MUCH = 'that is more than an account protects'
const TOO_MANY_SPACES = `at most ${MOST_SPACES} spaces hold something protected`
const TOO_MANY_WAYS = `at most ${MOST_PER_SPACE} notes and folders of one space are protected`
const BUSY = 'what is protected changed meanwhile, try again'
const TRIES = 8
interface Refusal {
  error: string
  status: 413 | 503
}
function overLimit({ spaces }: Protected, written: string): string | null {
  const ways = Object.values(spaces)
  if (ways.length > MOST_SPACES) return TOO_MANY_SPACES
  if (ways.some((one) => Object.keys(one).length > MOST_PER_SPACE)) return TOO_MANY_WAYS
  return byteLength(written) > MOST_BYTES ? TOO_MUCH : null
}
async function rewrite(env: Env, userId: string, change: (held: Protected) => Protected): Promise<Protected | Refusal> {
  for (let tried = 0; tried < TRIES; tried++) {
    const raw = await rawFor(env, userId)
    const held = readProtected(raw)
    const next = change(held)
    if (next === held) return next
    const written = JSON.stringify(next)
    const error = overLimit(next, written)
    if (error) return { error, status: 413 }
    const done = await env.DB.prepare('update users set protected = ?1 where id = ?2 and protected is ?3')
      .bind(written, userId, raw)
      .run()
    if (done.meta.changes) return next
  }
  return { error: BUSY, status: 503 }
}
export async function protectLikewise(
  env: Env,
  userId: string,
  spaceId: string,
  pairs: readonly { from: string; to: string }[],
): Promise<number | null> {
  const wanted = (held: Protected) =>
    pairs.filter(({ from, to }) => {
      const ways = held.spaces[spaceId]
      return ways?.[from] !== undefined && !covers(ways, to)
    })
  let added = 0
  const next = await rewrite(env, userId, (held) => {
    const adding = wanted(held)
    added = adding.length
    if (!adding.length) return held
    const ways = { ...held.spaces[spaceId] }
    for (const { from, to } of adding) {
      const way = ways[from]
      if (way) ways[to] = way
    }
    return { ...held, spaces: { ...held.spaces, [spaceId]: ways } }
  })
  if (!('error' in next)) return added
  if (next.status === 413) return null
  throw new Error(next.error)
}
function mergedWays(
  held: Record<string, Way>,
  base: Record<string, Way>,
  sent: Record<string, Way>,
): Record<string, Way> {
  const out = Object.fromEntries(Object.entries(held).filter(([key]) => !(key in base) || key in sent))
  for (const [key, way] of Object.entries(sent)) {
    if (base[key] !== way) out[key] = way
  }
  return out
}
export const protectedRoutes = new Hono<App>()
protectedRoutes.get('/', async (context) => {
  return context.json(await protectedFor(context.env, context.get('user').id))
})
protectedRoutes.put('/password', async (context) => {
  const body = await objectBody(context)
  if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
  const sent = passwordOf(body.password)
  if (!sent) return context.json({ error: 'password must be a hash the app wrote' }, 400)
  const next = await rewrite(context.env, context.get('user').id, (now) =>
    now.password && now.password.at >= sent.at ? now : { ...now, password: sent },
  )
  if ('error' in next) return context.json({ error: next.error }, next.status)
  return context.json(next)
})
protectedRoutes.put('/spaces/:id', async (context) => {
  const id = context.req.param('id')
  if (!SPACE_ID.test(id)) return context.json({ error: 'not a space' }, 400)
  const body = await objectBody(context)
  if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
  if (!isObject(body.protected)) return context.json({ error: 'protected must be an object' }, 400)
  const sent = waysOf(body.protected)
  const base = body.base === undefined ? null : waysOf(body.base)
  const next = await rewrite(context.env, context.get('user').id, (held) => {
    const ways = base ? mergedWays(held.spaces[id] ?? {}, base, sent) : sent
    const spaces = Object.fromEntries(Object.entries(held.spaces).filter(([one]) => one !== id))
    if (Object.keys(ways).length) spaces[id] = ways
    return { ...held, spaces }
  })
  if ('error' in next) return context.json({ error: next.error }, next.status)
  return context.json(next)
})
