import { AsyncLocalStorage, AsyncResource } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { vi } from 'vitest'
import { fakeLocks } from '../../../../test/fake-locks'

type Reply = [number, unknown]
interface Session {
  who: string
  guest: boolean
}
const LOST = new Promise<never>(() => undefined)
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex')
const tag = (who: string) => `[${who}]`
export const tagsIn = (value: unknown) =>
  new Set([...JSON.stringify(value ?? null).matchAll(/\[([ug]\w+)\]/g)].map((one) => one[1] ?? ''))
export function seeded(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    below: (most: number) => Math.floor(next() * most),
    pick: <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)] as T,
  }
}
export type Dice = ReturnType<typeof seeded>
interface Person {
  id: string
  name: string
  availability: string
  avatar: { s: string; l: string } | null
  settings: Record<string, unknown>
}
class Server {
  readonly sessions = new Map<string, Session>()
  readonly people = new Map<string, Person>()
  readonly handedOver = new Set<string>()
  readonly guests = new Map<string, string>()
  readonly pictures = new Map<string, string>()
  private readonly letIn = new Map<string, string>()
  private made = 0
  accountOf(letter: string): Person {
    const held = [...this.people.values()].find((one) => one.id.startsWith(`u${letter}`))
    if (held) return held
    const id = `u${letter}${String(++this.made)}`
    const person = { id, name: `Name ${tag(id)}`, availability: 'online', avatar: null, settings: {} }
    this.people.set(id, person)
    return person
  }
  open(who: string, guest = false): string {
    const token = `token-${String(++this.made)}-${who}`
    this.sessions.set(token, { who, guest })
    return token
  }
  newGuest() {
    const id = `g${String(++this.made)}`
    this.guests.set(id, `Guest ${tag(id)}`)
    const token = this.open(id, true)
    this.letIn.set(token, id)
    return { token, guest: { id, name: `Guest ${tag(id)}` } }
  }
  endOf(who: string) {
    for (const [token, one] of this.sessions) if (one.who === who) this.sessions.delete(token)
  }
  remove(who: string) {
    this.people.delete(who)
    this.endOf(who)
  }
  private userOf(person: Person) {
    const { id, name, availability, avatar } = person
    return { id, email: `${id}${tag(id)}@example.com`, name, availability, avatar, syncVersion: 2, nicks: {} }
  }
  answer(method: string, path: string, token: string, body: Record<string, unknown>): Reply {
    if (path === '/v1/auth/verify') {
      if (typeof body.email !== 'string' || !body.email) return [400, { error: 'say who' }]
      const person = this.accountOf(body.email)
      const guest = this.letIn.get(String(body.guest))
      if (guest) {
        this.handedOver.add(`${guest} to ${person.id}`)
        this.endOf(guest)
      }
      return [200, { token: this.open(person.id), user: this.userOf(person) }]
    }
    if (path.startsWith('/v1/auth/signout/')) {
      for (const one of this.sessions.keys()) if (path.endsWith(hashOf(one))) this.sessions.delete(one)
      return [200, { ok: true }]
    }
    const session = this.sessions.get(token)
    if (!session) return [401, { error: 'sign in first' }]
    const { who } = session
    const spaces = { spaces: [{ id: `space${tag(who)}`, name: `Space ${tag(who)}`, chats: true }], deleted: [] }
    if (path === '/v1/spaces') return [200, spaces]
    if (session.guest) {
      if (method === 'PATCH') this.guests.set(who, String(body.name))
      return path === '/v1/me' ? [200, { guest: { id: who, name: this.guests.get(who) } }] : [403, { error: 'no' }]
    }
    const person = this.people.get(who)
    if (!person) return [401, { error: 'sign in first' }]
    if (path === '/v1/me') {
      if (method === 'PATCH') person.name = String(body.name)
      return [200, { user: this.userOf(person) }]
    }
    if (path === '/v2/me/profile') {
      if (typeof body.availability === 'string') person.availability = body.availability
      return [200, { profile: { availability: person.availability } }]
    }
    if (path === '/v2/me/avatar') {
      person.avatar = method === 'PUT' ? (body as unknown as Person['avatar']) : null
      return [200, { profile: { avatar: person.avatar } }]
    }
    if (method === 'PUT' && path.startsWith('/v1/blobs/')) {
      this.pictures.set(path.slice('/v1/blobs/'.length), who)
      return [200, {}]
    }
    if (path === '/v1/settings') {
      if (method === 'PATCH') Object.assign(person.settings, body)
      return [200, { settings: { ...person.settings } }]
    }
    if (path.startsWith('/v2/people')) {
      return [200, { people: [{ id: 'pal', name: `Pal ${tag(who)}`, presence: 'active' }] }]
    }
    if (path.endsWith('/nicks')) return [200, { nicks: { pal: `Nick ${tag(who)}` } }]
    if (path === '/v1/mcp/token' || path === '/v1/mcp') {
      return [
        200,
        { exists: true, readOnly: true, lastUsedAt: null, clients: [{ id: 'c', name: `Client ${tag(who)}` }] },
      ]
    }
    if (path === '/v1/usage') return [200, { used: 1, limit: who.startsWith('ua') ? 1_000 : 2_000 }]
    return [200, {}]
  }
}
export interface Life {
  readonly name: string
  dead: boolean
  account: typeof import('../src/api').account
  people: typeof import('../../profiles/src/api').people
  connectors: typeof import('../src/api').connectors
  usage: typeof import('../src/api').usage
  owed: InstanceType<typeof import('../src/api').AccountOwed>
  wish: typeof import('../../profiles/src/api').chooseAvailability
  wear: typeof import('../../profiles/src/api').wearFace
  settle: () => Promise<void>
}
interface Realm {
  life: Life
  window: EventTarget
  letGo: Set<() => void>
}
export class Device {
  readonly kept = new Map<string, string>()
  readonly stored = new Set<string>()
  readonly server = new Server()
  readonly lives: Life[] = []
  readonly log: string[] = []
  online = true
  private readonly realms = new Map<Life, Realm>()
  private readonly here = new AsyncLocalStorage<Realm>()
  private locks = fakeLocks()
  private made = 0
  constructor(private readonly dice: Dice) {}
  private gone = () => this.here.getStore()?.life.dead === true
  install() {
    vi.useFakeTimers()
    const { setTimeout: later, setInterval: every } = globalThis
    const bound =
      (start: (run: () => void, ms?: number) => unknown) =>
      (run: (...all: unknown[]) => void, ms?: number, ...all: unknown[]) => {
        const realm = this.here.getStore()
        return start(
          AsyncResource.bind(() => {
            if (!realm?.life.dead) run(...all)
          }),
          ms,
        )
      }
    vi.stubGlobal('setTimeout', bound(later as never))
    vi.stubGlobal('setInterval', bound(every as never))
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      get: () => this.here.getStore()?.window,
    })
    const { kept } = this
    const wrote = (key: string, value: string | null) => {
      if (this.gone() || (kept.get(key) ?? null) === value) return
      if (value === null) kept.delete(key)
      else kept.set(key, value)
      if (key === 'orden:session' && value !== null) this.stored.add(value)
      const from = this.here.getStore()
      for (const realm of this.realms.values()) {
        if (realm === from) continue
        this.soon(realm, () => {
          realm.window.dispatchEvent(Object.assign(new Event('storage'), { key }))
        })
      }
    }
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => wrote(key, value),
      removeItem: (key: string) => wrote(key, null),
    })
    vi.stubGlobal('navigator', { locks: this.lockManager() })
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => this.fetched(url, init))
  }
  private lockManager(): LockManager {
    return {
      query: () => this.locks.query(),
      request: (name: string, ...rest: unknown[]) => {
        const realm = this.here.getStore()
        const run = rest.at(-1) as (lock: Lock | null) => unknown
        const held = AsyncResource.bind((lock: Lock | null) => {
          if (realm?.life.dead) return undefined
          return new Promise((done, fail) => {
            const end = () => done(undefined)
            realm?.letGo.add(end)
            Promise.resolve(run(lock))
              .then(done, fail)
              .finally(() => realm?.letGo.delete(end))
          })
        })
        return (this.locks.request as (...all: unknown[]) => Promise<unknown>)(name, ...rest.slice(0, -1), held)
      },
    }
  }
  private readonly ready = new Map<Realm, number>()
  private soon(realm: Realm, run: () => void) {
    const at = Math.max(Date.now() + this.dice.below(40), this.ready.get(realm) ?? 0)
    this.ready.set(realm, at)
    this.here.run(realm, () => {
      setTimeout(run, at - Date.now())
    })
  }
  private pause(most: number) {
    return new Promise<void>((done) => setTimeout(done, this.dice.below(most)))
  }
  private reach() {
    if (!this.online) throw new TypeError('offline')
  }
  private async fetched(url: string, init: RequestInit): Promise<Response> {
    const { pathname } = new URL(url)
    const header = (init.headers as Record<string, string> | undefined)?.authorization ?? ''
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
    if (this.gone()) return LOST
    await this.pause(400)
    this.reach()
    const [status, said] = this.server.answer(init.method ?? 'GET', pathname, header.slice('Bearer '.length), body)
    const text = JSON.stringify(said)
    await this.pause(400)
    if (this.gone()) return LOST
    this.reach()
    return new Response(text, { status })
  }
  in<T>(life: Life, run: () => T): T {
    const realm = this.realms.get(life)
    if (!realm) throw new Error(`${life.name} is gone`)
    return this.here.run(realm, run)
  }
  async start(): Promise<Life> {
    const life = { name: `w${String(++this.made)}`, dead: false } as Life
    const realm: Realm = { life, window: new EventTarget(), letGo: new Set() }
    this.realms.set(life, realm)
    await this.here.run(realm, async () => {
      vi.resetModules()
      const one = await import('../src/api')
      const profiles = await import('../../profiles/src/api')
      await one.warmCalls()
      life.account = one.account
      life.people = profiles.people
      life.connectors = one.connectors
      life.usage = one.usage
      life.wish = profiles.chooseAvailability
      life.wear = profiles.wearFace
      life.owed = new one.AccountOwed('orden:test-owed', ['preset'], () => undefined)
      life.settle = async () => {
        const { me } = one.account
        await this.pause(300)
        if (me?.stands()) one.account.settling.done()
      }
      one.account.settling.doneBy(life.settle)
      void one.account.restore()
    })
    this.lives.push(life)
    return life
  }
  end(life: Life) {
    const realm = this.realms.get(life)
    life.dead = true
    this.realms.delete(life)
    this.lives.splice(this.lives.indexOf(life), 1)
    for (const letGo of realm?.letGo ?? []) letGo()
  }
}
