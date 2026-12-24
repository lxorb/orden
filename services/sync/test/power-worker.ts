import server, { AccountHub as Hub, AppRelay as Relay, ChatLog as Log, NoteRoom as Room } from '../src/index'
import type { Env } from '../src/sync-server/src/api'

export type Mode = 'cut' | 'fails' | 'lost'
export interface Order {
  do: 'arm' | 'idle' | 'restart' | 'cron' | 'ahead' | 'wipe' | 'dump' | 'mails'
  at?: number
  mode?: Mode
  only?: string
  which?: string
  by?: number
}
type Work<T> = () => Promise<T>
type Method = (...given: unknown[]) => unknown
class Cut extends Error {}
const WRITES = /^\s*(?:with\b[\s\S]*?\)\s*)?(?:insert|update|delete|replace)\b/i
const power = {
  at: 0,
  mode: 'cut' as Mode,
  count: 0,
  off: false,
  names: [] as string[],
  dropped: [] as string[],
}
const running = new Set<{ name: string }>()
async function during<T>(name: string, work: Work<T>): Promise<T> {
  const one = { name }
  running.add(one)
  try {
    return await work()
  } finally {
    running.delete(one)
  }
}
const alarms = new Set<string>()
const awake = new Map<string, [space: keyof Env, id: string]>()
const realNow = Date.now.bind(Date)
let mails: { to: string; subject: string; text: string }[] = []
let ahead = 0
let seeded: Set<string> | null = null
Date.now = () => realNow() + ahead
function on(): void {
  if (power.off) throw new Cut('the power is off')
}
function counted(name: string): boolean {
  on()
  power.count++
  power.names.push(name)
  return power.count === power.at
}
async function step<T>(name: string, work: Work<T>): Promise<T> {
  const struck = counted(name)
  if (struck && power.mode !== 'lost') {
    power.off = power.mode === 'cut'
    throw new Cut(`${power.mode} at ${name}`)
  }
  const answer = await during(name, work)
  if (struck) throw new Cut(`lost at ${name}`)
  return answer
}
async function reading<T>(work: Work<T>): Promise<T> {
  on()
  return await work()
}
function over<T extends object>(target: T, methods: Record<string, Method>): T {
  return new Proxy(target, {
    get(held, key) {
      if (typeof key === 'string' && Object.hasOwn(methods, key)) return methods[key]
      const value: unknown = Reflect.get(held, key, held)
      return typeof value === 'function' ? (value as Method).bind(held) : value
    },
  })
}
const brief = (sql: string): string => sql.replace(/\s+/g, ' ').trim().slice(0, 90)
const inner = new WeakMap<object, { real: D1PreparedStatement; sql: string }>()
function statement(real: D1PreparedStatement, sql: string): D1PreparedStatement {
  const asked = (name: 'run' | 'all' | 'first' | 'raw') => () => {
    const work = async () => await (real[name] as Method).call(real)
    return WRITES.test(sql) ? step(brief(sql), work) : reading(work)
  }
  const held = over(real, {
    bind: (...values) => statement(real.bind(...values), sql),
    run: asked('run'),
    all: asked('all'),
    first: asked('first'),
    raw: asked('raw'),
  })
  inner.set(held, { real, sql })
  return held
}
function database(db: D1Database): D1Database {
  return over(db, {
    prepare: (sql) => statement(db.prepare(String(sql)), String(sql)),
    batch: (given) => {
      const all = (given as D1PreparedStatement[]).map((one) => inner.get(one))
      const work = async () => await db.batch(all.flatMap((one) => (one ? [one.real] : [])))
      const writes = all.flatMap((one) => (one && WRITES.test(one.sql) ? [brief(one.sql).slice(0, 40)] : []))
      return writes.length
        ? step(`batch of ${String(all.length)}: ${writes.slice(0, 3).join(' | ')}`, work)
        : reading(work)
    },
  })
}
function bucket(real: R2Bucket): R2Bucket {
  const called = (name: 'get' | 'head' | 'list' | 'put' | 'delete', ...given: unknown[]) =>
    (real[name] as Method).apply(real, given) as Promise<unknown>
  const kindOf = (key: unknown) => String(Array.isArray(key) ? key[0] : key).split('/')[0] ?? ''
  return over(real, {
    get: (...given) => reading(() => called('get', ...given)),
    head: (...given) => reading(() => called('head', ...given)),
    list: (...given) => reading(() => called('list', ...given)),
    put: (...given) => step(`put ${kindOf(given[0])}`, () => called('put', ...given)),
    delete: (...given) => step(`delete ${kindOf(given[0])}`, () => called('delete', ...given)),
  })
}
function namespace(real: DurableObjectNamespace, space: keyof Env): DurableObjectNamespace {
  return over(real, {
    get: (id) => {
      const known = id as DurableObjectId
      awake.set(`${space}/${known.toString()}`, [space, known.toString()])
      const stub = real.get(known)
      return over(stub, { fetch: (...given) => reading(() => stub.fetch(...(given as Parameters<typeof stub.fetch>))) })
    },
  })
}
function wired(env: Env): Env {
  const { ROOMS, HUB, CHATS, APPS } = env
  return {
    ...env,
    DB: database(env.DB),
    NOTES: bucket(env.NOTES),
    ...(ROOMS && { ROOMS: namespace(ROOMS, 'ROOMS') }),
    ...(HUB && { HUB: namespace(HUB, 'HUB') }),
    ...(CHATS && { CHATS: namespace(CHATS, 'CHATS') }),
    ...(APPS && { APPS: namespace(APPS, 'APPS') }),
    EMAIL: {
      send: ({ to, subject, text }) =>
        step(`mail ${subject.replace(/\d/g, '')}`, () => {
          mails.push({ to: String(to), subject, text: text ?? '' })
          return Promise.resolve({})
        }),
    },
  }
}
function tracked(name: string, work: Promise<unknown>): Promise<unknown> {
  return during(name, () =>
    work.catch((error: unknown) => {
      if (!(error instanceof Cut)) throw error
    }),
  )
}
function storage(real: DurableObjectStorage, id: string): DurableObjectStorage {
  const called = (name: 'put' | 'delete' | 'deleteAll' | 'get' | 'list', ...given: unknown[]) =>
    (real[name] as Method).apply(real, given) as Promise<unknown>
  const named = (key: unknown) => (typeof key === 'string' ? key : 'entries').replace(/[\d/].*/, '')
  return over(real, {
    get: (...given) => reading(() => called('get', ...given)),
    list: (...given) => reading(() => called('list', ...given)),
    put: (...given) => step(`room puts ${named(given[0])}`, () => called('put', ...given)),
    delete: (...given) => step(`room deletes ${named(given[0])}`, () => called('delete', ...given)),
    deleteAll: (...given) => step('room deletes all', () => called('deleteAll', ...given)),
    setAlarm: () =>
      step('room sets its alarm', async () => {
        alarms.add(id)
        await real.setAlarm(realNow() + 5)
      }),
    deleteAlarm: () =>
      step('room drops its alarm', async () => {
        alarms.delete(id)
        await real.deleteAlarm()
      }),
  })
}
function state(real: DurableObjectState): DurableObjectState {
  const kept = storage(real.storage, real.id.toString())
  return new Proxy(real, {
    get(held, key) {
      if (key === 'storage') return kept
      if (key === 'waitUntil')
        return (work: Promise<unknown>) => {
          held.waitUntil(tracked('a room', work))
        }
      const value: unknown = Reflect.get(held, key, held)
      return typeof value === 'function' ? (value as Method).bind(held) : value
    },
  })
}
interface Living {
  fetch(request: Request): Promise<Response>
  alarm?(): Promise<void>
  webSocketMessage?(...given: unknown[]): unknown
  webSocketClose?(...given: unknown[]): unknown
  webSocketError?(...given: unknown[]): unknown
}
function powered(Real: new (ctx: DurableObjectState, env: Env) => unknown) {
  return class {
    private readonly living: Living
    constructor(
      private readonly real: DurableObjectState,
      env: Env,
    ) {
      this.living = new Real(state(real), wired(env)) as Living
    }
    async fetch(request: Request): Promise<Response> {
      if (request.headers.has('x-power-restart')) this.real.abort('the power went off')
      return await this.living.fetch(request)
    }
    async alarm(): Promise<void> {
      const id = this.real.id.toString()
      alarms.delete(id)
      try {
        await tracked('an alarm', this.living.alarm?.() ?? Promise.resolve())
      } finally {
        if (power.off) {
          alarms.add(id)
          await this.real.storage.setAlarm(realNow() + 50)
        }
      }
    }
  }
}
export const NoteRoom = powered(Room)
export const AccountHub = powered(Hub)
export const ChatLog = powered(Log)
export const AppRelay = powered(Relay)
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
const GIVEN_UP_AFTER = 1500
async function idle(): Promise<void> {
  let still = 0
  let before = ''
  let since = realNow()
  for (const start = realNow(); still < 3;) {
    if (realNow() - start > 20_000) throw new Error(`never idle: ${before}`)
    const left = [...[...running].map((one) => one.name), ...(power.off ? [] : [...alarms])]
    const now = `${String(power.count)} ${left.join(', ')}`
    if (now !== before) {
      before = now
      since = realNow()
    } else if (left.length && !alarms.size && realNow() - since > GIVEN_UP_AFTER) {
      power.dropped.push(...left)
      running.clear()
      continue
    }
    still = left.length ? 0 : still + 1
    await pause(still ? 1 : 3)
  }
}
async function restarted(env: Env): Promise<void> {
  for (const [space, id] of awake.values()) {
    const held = env[space] as DurableObjectNamespace
    await held
      .get(held.idFromString(id))
      .fetch('https://room/', { headers: { 'x-power-restart': '1' } })
      .catch(() => undefined)
  }
  running.clear()
  Object.assign(power, { off: false, at: 0 })
}
async function tables(env: Env): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `select name from sqlite_master where type = 'table' and name not like 'sqlite%' and name not like '\\_cf%' escape '\\'
        and name not like 'note\\_search\\_%' escape '\\' and name != 'd1_migrations' order by name`,
  ).all<{ name: string }>()
  return results.map((one) => one.name)
}
async function rowsOf(env: Env, names: string[]): Promise<Record<string, unknown[]>> {
  const answers = await env.DB.batch<Record<string, unknown>>(
    names.map((one) => env.DB.prepare(`select * from "${one}"`)),
  )
  return Object.fromEntries(names.map((one, at) => [one, answers[at]?.results ?? []]))
}
async function objects(env: Env): Promise<{ key: string; size: number }[]> {
  const found: { key: string; size: number }[] = []
  for (let cursor: string | undefined; ;) {
    const page = await env.NOTES.list(cursor ? { cursor } : {})
    found.push(...page.objects.map(({ key, size }) => ({ key, size })))
    if (!page.truncated) return found
    cursor = page.cursor
  }
}
async function wiped(env: Env): Promise<void> {
  const names = await tables(env)
  if (!seeded) {
    const rows = await rowsOf(env, names)
    seeded = new Set(names.filter((one) => rows[one]?.length))
  }
  const kept = seeded
  await env.DB.batch([
    env.DB.prepare('pragma defer_foreign_keys = on'),
    ...names.filter((one) => !kept.has(one)).map((one) => env.DB.prepare(`delete from "${one}"`)),
  ])
  const keys = (await objects(env)).map((one) => one.key)
  if (keys.length) await env.NOTES.delete(keys)
  awake.clear()
  alarms.clear()
  running.clear()
  Object.assign(power, { off: false, at: 0, count: 0, names: [], dropped: [] })
  mails = []
  ahead = 0
}
async function ordered(order: Order, env: Env, context: ExecutionContext): Promise<unknown> {
  switch (order.do) {
    case 'arm':
      Object.assign(power, { at: order.at ?? 0, mode: order.mode ?? 'cut', count: 0, names: [], dropped: [] })
      return {}
    case 'idle':
      await idle()
      return { names: power.names, off: power.off, dropped: power.dropped }
    case 'restart':
      await restarted(env)
      return {}
    case 'ahead':
      ahead += order.by ?? 0
      return {}
    case 'cron': {
      const event = { cron: order.which ?? '* * * * *', scheduledTime: Date.now(), noRetry: () => undefined }
      server.scheduled(event as unknown as ScheduledEvent, wired(env), waiting(context))
      await idle()
      return { names: power.names, off: power.off }
    }
    case 'wipe':
      await wiped(env)
      return {}
    case 'dump':
      return { rows: await rowsOf(env, await tables(env)), objects: await objects(env) }
    case 'mails':
      return mails
  }
}
function waiting(context: ExecutionContext): ExecutionContext {
  return over(context, {
    waitUntil: (work) => {
      context.waitUntil(tracked('later work', work as Promise<unknown>))
    },
  })
}
export default {
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/power') {
      try {
        return Response.json(await ordered(await request.json<Order>(), env, context))
      } catch (error) {
        return new Response(String(error instanceof Error ? error.stack : error), { status: 500 })
      }
    }
    const asked = new Request(`${env.APP_ORIGIN}${url.pathname}${url.search}`, request)
    return await server.fetch(asked, wired(env), waiting(context))
  },
}
