import 'fake-indexeddb/auto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { IDBFactory } from 'fake-indexeddb'
import { vi } from 'vitest'
import type { Held } from '../src/rows'
import type { PassStore } from '../src/store.svelte'
import type { TrustProblem } from '../src/trust-problem'

const ORIGIN = 'https://orden.so'
const TRACED = process.env.PASS_TRACE !== undefined
const FAST = { m: 64, t: 1, p: 1 }
export interface Person {
  email: string
  id: string
  token: string
  passwords: string[]
  recoveries: string[]
}
export interface Landing {
  n: number
  by: string
  device: string
  role: string | null
  members: string[]
  vault: string
  id: string
  key: string
  body: string
  keyVersion: number
}
interface TestEnv {
  DB: { batch(statements: { run(): Promise<unknown> }[]): Promise<unknown[]> }
  db: {
    exec(sql: string): void
    prepare(sql: string): { all(...args: unknown[]): unknown[]; get(...args: unknown[]): unknown }
  }
  close(): void
}
interface Row {
  id: string
  vault?: string
  key: string
  keyVersion: number
  rev: number
  pending: boolean
  deleted: boolean
}
interface Here {
  device: Device
  boot: number
}
export class Dead extends Error {
  constructor() {
    super('the power is gone')
  }
}
const here = new AsyncLocalStorage<Here>()
const realLocks = navigator.locks
const spare = new IDBFactory()
const spareStorage = new Map<string, string>()
let world: World | null = null

function step(): Device | null {
  const at = here.getStore()
  if (!at) return null
  const { device, boot } = at
  if (boot !== device.boot) throw new Dead()
  if (device.cutIn !== null && device.cutIn-- <= 0) {
    device.cut()
    throw new Dead()
  }
  return device
}
type Call = (this: object, ...args: unknown[]) => unknown
function wrapped(on: object, name: string, before: (at: unknown, args: readonly unknown[]) => void) {
  const was = Reflect.get(on, name) as Call
  Reflect.set(on, name, function (this: object, ...args: unknown[]) {
    before(this, args)
    return was.apply(this, args)
  } satisfies Call)
}
wrapped(IDBDatabase.prototype, 'transaction', (_, [, mode]) => {
  if (step()?.full && mode === 'readwrite') throw new DOMException('the disk is full', 'QuotaExceededError')
})
wrapped(IDBObjectStore.prototype, 'put', (at, [row]) => {
  const device = here.getStore()?.device
  if (device && at instanceof IDBObjectStore) world?.kept(device, at.name, row as Row)
})
const defined = (on: object, name: string, get: () => unknown) =>
  Object.defineProperty(on, name, { configurable: true, get })
defined(globalThis, 'indexedDB', () => here.getStore()?.device.disk ?? spare)
defined(globalThis, 'localStorage', () => {
  const kept = here.getStore()?.device.storage ?? spareStorage
  return {
    get length() {
      return kept.size
    },
    key: (at: number) => [...kept.keys()][at] ?? null,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
    clear: () => kept.clear(),
  }
})
defined(navigator, 'locks', () => {
  const at = here.getStore()
  if (!at) return realLocks
  const known = at.device.locks.get(at.boot)
  if (known) return known
  const mine = `${String(at.device.id)}/${String(at.boot)}/`
  const made = {
    request: (name: string, ...rest: unknown[]) =>
      (realLocks.request as (...args: unknown[]) => Promise<unknown>).call(realLocks, mine + name, ...rest),
    query: async () => {
      const { held = [] } = await realLocks.query()
      return {
        held: held
          .filter((one) => one.name?.startsWith(mine))
          .map((one) => ({ ...one, name: one.name?.slice(mine.length) })),
      }
    },
  }
  at.device.locks.set(at.boot, made)
  return made
})
class Channel {
  onmessage: ((event: { data: unknown }) => void) | null = null
  private readonly heard = new Set<(event: { data: unknown }) => void>()
  private readonly at = here.getStore()
  constructor(readonly name: string) {
    this.at?.device.channels.push(this)
  }
  addEventListener(_type: string, run: (event: { data: unknown }) => void) {
    this.heard.add(run)
  }
  removeEventListener(_type: string, run: (event: { data: unknown }) => void) {
    this.heard.delete(run)
  }
  postMessage(data: unknown) {
    if (!this.at || this.at.boot !== this.at.device.boot) return
    for (const one of this.at.device.channels) if (one !== this && one.name === this.name) one.hear(data)
  }
  private hear(data: unknown) {
    const { at } = this
    if (!at || at.boot !== at.device.boot) return
    queueMicrotask(() =>
      here.run(at, () => {
        this.onmessage?.({ data })
        for (const run of this.heard) run({ data })
      }),
    )
  }
  close() {
    this.heard.clear()
  }
}
vi.stubGlobal('BroadcastChannel', Channel)
const clock = Date.now
Date.now = () => clock() + (here.getStore()?.device.skew ?? 0)
const serverApp = async () => {
  const at = new URL('../../../../../../services/sync/src/index.ts', import.meta.url).href
  return (
    (await import(/* @vite-ignore */ at)) as { default: { fetch(request: Request, env: unknown): Promise<Response> } }
  ).default
}
const answered = await serverApp()
async function sent(request: Request): Promise<Response> {
  const device = step()
  const { env } = world ?? {}
  if (!device || !env) throw new TypeError('nobody is there')
  await new Promise(setImmediate)
  if (!device.online) throw new TypeError('offline')
  const heard = request.clone()
  const said = world?.before(device, heard)
  const response = await here.exit(() => answered.fetch(request, env))
  const [text, bytes] = await Promise.all([heard.text().catch(() => ''), response.clone().arrayBuffer()])
  if (response.ok) said?.(text)
  else if (TRACED)
    world?.heard.push(
      `  ${device.name} ${request.method} ${request.url.slice(-60)} ${String(response.status)} ${new TextDecoder().decode(bytes).slice(0, 60)}`,
    )
  step()
  if (world?.random.chance(device.losing)) throw new TypeError('the answer was lost')
  return new Response(bytes, { status: response.status, headers: response.headers })
}
vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
  const headers = new Headers(init.headers)
  if (init.body instanceof Uint8Array) headers.set('content-length', String(init.body.byteLength))
  return sent(new Request(input, { ...init, headers }))
})
vi.mock('../../accounts/src/api', () => {
  const person = () => here.getStore()?.device.person ?? null
  return {
    BASE: ORIGIN,
    account: {
      restoring: false,
      guest: false,
      get signIn() {
        return person()
      },
      get user() {
        return person()
      },
      get me() {
        const token = person()?.token
        return token ? { stands: () => true, ask: (question: (token: string) => unknown) => question(token) } : null
      },
      forgetWithSession: () => undefined,
    },
    request: async (path: string, { method, body }: { method?: string; body?: unknown }) => {
      const response = await sent(
        new Request(`${ORIGIN}${path}`, {
          method: method ?? (body === undefined ? 'GET' : 'POST'),
          headers: { authorization: `Bearer ${person()?.token ?? ''}`, 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      )
      const text = await response.text()
      const said: unknown = text ? JSON.parse(text) : null
      if (response.ok) return said
      const error = (said as { error?: string } | null)?.error ?? `request failed (${String(response.status)})`
      throw Object.assign(new Error(error), { status: response.status, body: said })
    },
  }
})
vi.mock('../../held-database/src/api', async (real) => {
  const { heldDatabase, ...rest } = await real<typeof import('../../held-database/src/api')>()
  type Made = ReturnType<typeof heldDatabase>
  return {
    ...rest,
    heldDatabase: (...args: Parameters<typeof heldDatabase>): Made => {
      const made = new WeakMap<Here, Made>()
      const mine = () => {
        const at = here.getStore()
        if (!at) throw new Error('a database for nobody')
        const known = made.get(at) ?? heldDatabase(...args)
        made.set(at, known)
        return known
      }
      return {
        within: (...asked) => mine().within(...asked),
        shape: () => mine().shape(),
        close: () => mine().close(),
      }
    },
  }
})
vi.mock('../../gates/src/api', () => ({ passOn: () => true }))
vi.mock('../../sync-client/src/api', () => ({ hub: { device: null } }))
vi.mock('../../ui-kit/src/api', () => ({
  message: (error: unknown, words: string) => (error instanceof Error ? error.message : words),
}))

interface PassSync {
  state: string
  invites: { vault: string; from: string; key: string | null }[]
  refresh(): Promise<void>
}
interface Graph {
  pass: PassStore
  sync: PassSync
  local: typeof import('../src/local')
  rows: typeof import('../src/rows')
  deviceRows: (typeof import('../src/device-rows'))['deviceRows']
  keys: typeof import('@orden/pass/keys')
  waiting: () => Promise<unknown[]>
}
let loading: Promise<unknown> = Promise.resolve()
export class Window {
  graph!: Graph
  readonly touched: string[] = []
  readonly at: Here
  constructor(readonly device: Device) {
    this.at = { device, boot: device.boot }
  }
  get alive() {
    return this.at.boot === this.device.boot
  }
  get pass() {
    return this.graph.pass
  }
  run<T>(work: () => Promise<T>): Promise<T> {
    return Promise.race([here.run(this.at, work), this.device.dying])
  }
  async load() {
    const one = loading.then(() =>
      this.run(async () => {
        vi.resetModules()
        const [store, syncing, local, rows, device, keys, queue] = await Promise.all([
          import('../src/store.svelte'),
          import('../src/syncing.svelte'),
          import('../src/local'),
          import('../src/rows'),
          import('../src/device-rows'),
          import('@orden/pass/keys'),
          import('../src/file-queue'),
        ])
        store.configurePass({ kdf: FAST, pinKdf: FAST })
        this.graph = {
          pass: store.pass,
          sync: syncing.passSync,
          local,
          rows,
          deviceRows: device.deviceRows,
          keys,
          waiting: () => queue.waitingFiles(device.deviceRows),
        }
        store.pass.synced = () => this.synced()
        store.pass.distrusted = (problem) => world?.distrusted.push({ ...problem, by: this.device.name })
        await store.pass.start()
      }),
    )
    loading = one.catch(() => undefined)
    await one
  }
  held(): Promise<Held | null> {
    return this.pass.whole((held) => Promise.resolve({ answer: held }))
  }
  async synced(): Promise<void> {
    const { sync } = this.graph
    const from = world?.n ?? 0
    await sync.refresh()
    await sync.refresh()
    if (sync.state === 'synced' && this.pass.state === 'open') this.device.knows = Math.max(this.device.knows, from)
  }
  async adopted(): Promise<void> {
    for (const password of this.pass.conflict ? this.device.person.passwords : []) {
      if (await this.pass.adoptAccountPass(password)) return
    }
  }
  async unlock(): Promise<string | null> {
    if (this.pass.state === 'open') return ''
    for (const password of [...this.device.person.passwords].reverse()) {
      if (await this.pass.unlock({ password })) return password
    }
    return null
  }
}
let devices = 0
export class Device {
  readonly id = ++devices
  disk = new IDBFactory()
  readonly storage = new Map<string, string>()
  readonly locks = new Map<number, unknown>()
  channels: Channel[] = []
  boot = 0
  online = true
  full = false
  losing = 0
  skew = 0
  knows = 0
  cutIn: number | null = null
  readonly held = new Map<string, number>()
  windows: Window[] = []
  dying!: Promise<never>
  private die!: (error: Error) => void
  constructor(
    readonly name: string,
    readonly person: Person,
  ) {
    this.live()
  }
  private live() {
    this.dying = new Promise<never>((_, reject) => (this.die = reject))
    this.dying.catch(() => undefined)
  }
  cut() {
    this.boot++
    this.cutIn = null
    this.windows = []
    this.channels = []
    const { die } = this
    this.live()
    die(new Dead())
  }
  async open(): Promise<Window> {
    const made = new Window(this)
    await made.load()
    if (!made.alive) throw new Dead()
    this.windows.push(made)
    return made
  }
}
export interface Chance {
  next(): number
  int(below: number): number
  chance(probability: number): boolean
  pick<T>(list: readonly T[]): T | undefined
}
export class World {
  n = 0
  readonly landings: Landing[] = []
  readonly closed: { n: number; vault: string; seen: Record<string, number> }[] = []
  readonly outs: { n: number; vault: string; email: string }[] = []
  readonly distrusted: (TrustProblem & { by: string })[] = []
  readonly keys = new Map<string, { person: Person; key: string }>()
  readonly devices: Device[] = []
  readonly heard: string[] = []
  constructor(
    readonly env: TestEnv,
    readonly random: Chance,
  ) {
    env.DB.batch = async (statements) => {
      env.db.exec('begin')
      try {
        const all = statements.map((one) => one.run())
        env.db.exec('commit')
        return await Promise.all(all)
      } catch (error) {
        env.db.exec('rollback')
        throw error
      }
    }
  }
  kept(device: Device, store: string, { vault = '', id, key, keyVersion, rev, pending, deleted }: Row) {
    if (store === 'vaults') {
      const at = `${id}:${String(keyVersion)}`
      if (!this.keys.has(at)) this.keys.set(at, { person: device.person, key })
      device.held.set(id, Math.max(keyVersion, device.held.get(id) ?? 0))
    }
    if (store !== 'items' || !TRACED) return
    const said = [String(rev), ...(pending ? ['pending'] : []), ...(deleted ? ['deleted'] : [])].join(' ')
    this.heard.push(`  ${device.name} keeps ${vault.slice(0, 4)}/${id.slice(0, 4)} ${said}`)
  }
  roleOf(vault: string, email: string): string | null {
    const row = this.env.db
      .prepare(`select role from pass_members where vault_id = ? and email = ? and state = 'active'`)
      .get(vault, email) as { role: string } | undefined
    return row?.role ?? null
  }
  membersOf(vault: string): string[] {
    const rows = this.env.db
      .prepare(`select email from pass_members where vault_id = ? and state = 'active'`)
      .all(vault) as { email: string }[]
    return rows.map((one) => one.email)
  }
  before(device: Device, request: Request): (sent: string) => void {
    const { pathname } = new URL(request.url)
    const [, , , what = '', vault = '', id = '', more = ''] = pathname.split('/').map(decodeURIComponent)
    const { email } = device.person
    const role = this.roleOf(vault, email)
    const { method } = request
    return (text) => {
      const n = ++this.n
      this.heard.push(
        `${String(n)} ${device.name} ${method} ${pathname.replace('/v2/pass/', '').replace(/[0-9a-f-]{36}/g, (one) => one.slice(0, 4))}`,
      )
      if (what === 'vaults' && method === 'DELETE' && !id)
        this.closed.push({ n, vault, ...(JSON.parse(text) as { seen: Record<string, number> }) })
      if (what === 'vaults' && method === 'DELETE' && id === 'members') this.outs.push({ n, vault, email: more })
      if (what !== 'items' || method === 'DELETE' || method === 'GET') return
      const body = JSON.parse(text) as { to?: string; key: string; body: string; keyVersion: number }
      const into = more === 'move' ? (body.to ?? '') : vault
      const members = this.membersOf(into)
      this.landings.push({ ...body, n, by: email, device: device.name, role, members, vault: into, id })
    }
  }
}
export function worldOf(env: TestEnv, random: Chance): World {
  world = new World(env, random)
  return world
}
