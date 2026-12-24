import { AsyncLocalStorage } from 'node:async_hooks'
import { vi } from 'vitest'
import { type Accounts, accountsText, NONE, removed } from '../accounts'
import type { ProviderKind } from '../kinds'
import type { SignedIn } from '../providers'
import { fingerprint, printIn } from './crypto'
import { type Contents, only, same, without } from './merge'
import { at, nameIn, type Shelf, shelfIn, shelfText, type Table, tableOf } from './shelf'

const byKey = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : 1)
const asRustWrites = (text: string) =>
  JSON.stringify(JSON.parse(text), (_, one: unknown) =>
    one && typeof one === 'object' && !Array.isArray(one) ? Object.fromEntries(Object.entries(one).sort(byKey)) : one,
  )
const SESSION = 'orden:session'
const failed = () => new TypeError('Failed to fetch')
const refused = (status: number, said: string) => Object.assign(new Error(said), { status })
export class Server {
  rev = 0
  contents: string | null = null
  writes = 0
  opens = true
  readonly every: Contents[] = []
  answer(path: string, method = 'GET', body: Record<string, unknown> = {}): Promise<unknown> {
    if (path !== '/v2/ai/accounts') return Promise.reject(new Error(`${method} ${path} is not a route`))
    if (method === 'GET') return Promise.resolve({ rev: this.rev, contents: this.opens ? this.contents : null })
    if (body.rev !== this.rev) return Promise.reject(refused(409, 'stale'))
    this.rev += 1
    this.writes += 1
    this.contents = String(body.contents)
    this.every.push(this.held())
    return Promise.resolve({ rev: this.rev })
  }
  held(): Contents {
    return JSON.parse(this.contents ?? 'null') as Contents
  }
  put(contents: string): void {
    this.contents = contents
    this.rev += 1
  }
}
export class Machine {
  readonly storage = new Map<string, string>()
  ring: Record<string, string> = {}
  tokens: Record<string, string> = {}
  homes: Record<string, string> = {}
  made: Record<string, string> = {}
  pays = 'a@example.com'
  browser: () => Promise<unknown> = () => Promise.resolve()
  private readonly silent = new Set<string>()
  readonly bad = {
    add: (id: string) => this.silent.add(this.table.names[id] ?? id),
    has: (id: string) => this.silent.has(this.table.names[id] ?? id),
    clear: () => this.silent.clear(),
  }
  goesSilent(...names: string[]): void {
    for (const name of names) this.silent.add(name)
  }
  full = false
  text: string | null = null
  stamp = 0
  readonly heard: (() => void)[] = []
  line: 'up' | 'down' | 'cut' | 'lost' = 'up'
  step: () => Promise<unknown> = () => Promise.resolve()
  readonly windows: (() => void)[] = []
  name = `${crypto.randomUUID()} `
  constructor(public server: Server) {
    this.who = 'u1'
  }
  get who(): string | null {
    return this.storage.get(SESSION) ?? null
  }
  set who(who: string | null) {
    if (who) this.storage.set(SESSION, who)
    else this.storage.delete(SESSION)
    for (const hears of this.windows) hears()
  }
  boots(): void {
    this.name = `${crypto.randomUUID()} `
    this.heard.length = 0
    this.windows.length = 0
    this.step = () => Promise.resolve()
  }
  starts(server: Server): void {
    this.server = server
    this.line = 'up'
    this.ring = {}
    this.tokens = {}
    this.homes = {}
    this.bad.clear()
    this.full = false
    this.storage.clear()
    this.who = 'u1'
    this.keep(accountsText(NONE))
  }
  get shelf(): Shelf {
    return context.run(this, () => shelfIn(JSON.parse(this.text ?? accountsText(NONE)) as Record<string, unknown>))
  }
  get table(): Table {
    return tableOf(this.shelf)
  }
  private set(change: Partial<Table>): void {
    this.keep(shelfText(at(this.shelf, this.shelf.owner, (table) => ({ ...table, ...change }))))
  }
  get accounts(): Accounts {
    return this.table.accounts
  }
  set accounts(accounts: Accounts) {
    this.set({ accounts })
  }
  get keys(): Record<string, string> {
    return this.keysOf(this.table)
  }
  set keys(keys: Record<string, string>) {
    const names = { ...Object.fromEntries(Object.keys(keys).map((id) => [id, id])), ...this.table.names }
    for (const name of Object.values(names)) Reflect.deleteProperty(this.ring, name)
    for (const [id, key] of Object.entries(keys)) this.ring[names[id] ?? id] = key
    this.set({ names })
  }
  keysOf(table: Table): Record<string, string> {
    return Object.fromEntries(
      Object.entries(table.names).flatMap(([id, name]) => {
        const key = this.ring[name]
        return key === undefined ? [] : [[id, key]]
      }),
    )
  }
  parked(who = 'u1'): Record<string, string> {
    return this.keysOf(tableOf(this.shelf, who))
  }
  private agreed(): Record<string, string> {
    const { base, names } = this.table
    return only(base?.keys ?? {}, (id, print) => printIn(names[id] ?? '') === print)
  }
  losesKeys(): void {
    this.keys = without(this.keys, Object.keys(this.agreed()))
  }
  losesAccounts(): void {
    const agreed = this.agreed()
    const shared = this.table.base?.accounts.accounts ?? []
    const lost = this.accounts.accounts.filter((one) => one.id in agreed && shared.some((was) => same(was, one)))
    this.accounts = lost.reduce((state, one) => removed(state, one.id), this.accounts)
  }
  async wasOlder(accounts: Accounts, agreed: Record<string, string>): Promise<void> {
    this.keep(accountsText(accounts))
    if (!this.who) return
    const keys: Record<string, string> = {}
    for (const [id, key] of Object.entries(agreed)) keys[id] = await fingerprint(key)
    this.storage.set('orden:ai-vault-account', this.who)
    this.storage.set(`orden:ai-accounts-base:${this.who}`, JSON.stringify({ accounts, keys, seen: {} }))
  }
  keep(text: string): void {
    this.text = asRustWrites(text)
    this.stamp += 1
    for (const one of this.heard) one()
  }
  async sayRing(command: string, name: string, secret: string): Promise<unknown> {
    if (this.silent.has(name)) throw new Error('the keyring does not answer')
    await this.step()
    if (command === 'secret_read') return this.ring[name] ?? null
    if (command === 'secret_forget') Reflect.deleteProperty(this.ring, name)
    else if (command !== 'secret_write') throw new Error(`${command} is no word of the keyring`)
    else if (this.full) throw new Error('the keyring takes nothing')
    else this.ring[name] = secret
    return null
  }
  async says(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
    if (command === 'secret_copies_forget') return null
    if (command.startsWith('secret_')) return this.sayRing(command, String(args.name), String(args.secret))
    const at = String(args.name ?? args.home)
    if (this.silent.has(at)) throw new Error('the program does not answer')
    await this.step()
    if (command === 'chatgpt_sign_in') await this.browser()
    if (command === 'chatgpt_sign_in') this.made[at] = this.pays
    else if (command === 'chatgpt_keep') this.tokens[at] = this.made[at] ?? ''
    else if (command === 'chatgpt_sign_out') Reflect.deleteProperty(this.tokens, at)
    else if (command === 'ai_cli_forget') Reflect.deleteProperty(this.homes, at)
    else if (command === 'chatgpt_token') return `token of ${this.tokens[at] ?? ''}`
    else if (command === 'chatgpt_account') return at in this.tokens ? { email: this.tokens[at] } : null
    else if (command === 'ai_cli_status') {
      const email = this.homes[at]
      return { program: 'claude', code: 0, out: JSON.stringify({ loggedIn: !!email, email }) }
    } else throw new Error(`${command} is no word of the device`)
    return null
  }
  async call(path: string, method?: string, body?: unknown): Promise<unknown> {
    const { server, line } = this
    await Promise.resolve()
    if (line === 'down' || (method === 'PUT' && line === 'cut')) throw failed()
    const said = await server.answer(path, method, body as Record<string, unknown>)
    if (method === 'PUT' && line === 'lost') throw failed()
    return said
  }
}
const context = new AsyncLocalStorage<Machine>()
const nowhere = new Machine(new Server())
const here = () => context.getStore() ?? nowhere
vi.stubGlobal('localStorage', {
  get length() {
    return here().storage.size
  },
  key: (index) => [...here().storage.keys()][index] ?? null,
  getItem: (key) => here().storage.get(key) ?? null,
  setItem: (key, value) => {
    here().storage.set(key, value)
  },
  removeItem: (key) => {
    here().storage.delete(key)
  },
  clear: () => {
    here().storage.clear()
  },
} satisfies Storage)
const locks = globalThis.navigator.locks
vi.spyOn(globalThis.navigator, 'locks', 'get').mockReturnValue({
  query: () => locks.query(),
  request: (name: string, options: LockOptions, granted: LockGrantedCallback<unknown>) => {
    const machine = here()
    const [how, then] =
      typeof options === 'function' ? [{}, options as LockGrantedCallback<unknown>] : [options, granted]
    return locks.request(machine.name + name, how, (lock) => context.run(machine, () => then(lock)))
  },
} as LockManager)
vi.doMock('../accounts-file', () => ({
  COPY: 'orden:ai-shelf',
  STALE: 'stale',
  readKept: () => Promise.resolve({ text: here().text, stamp: String(here().stamp) }),
  writeKept: async (text: string, stamp: string) => {
    await here().step()
    if (stamp !== String(here().stamp)) throw new Error('stale')
    here().keep(text)
    return String(here().stamp)
  },
  hearChanges: (on: () => void) => {
    here().heard.push(on)
    return Promise.resolve()
  },
}))
vi.doMock('../../../sync-client/src/api', () => ({ hub: { on: vi.fn(), opened: vi.fn() } }))
vi.doMock('../../../platform/src/api', async (original) => ({
  ...(await original<object>()),
  isNative: true,
  isDesktop: true,
}))
const person = (id: string) => ({ id, email: `${id}@example.com`, name: null, syncVersion: 2 })
vi.doMock('../../../accounts/src/routes', () => ({
  routes: {
    me: (token: string) => (here().line === 'up' ? Promise.resolve({ user: person(token) }) : Promise.reject(failed())),
    listSpaces: () => Promise.resolve({ spaces: [], deleted: [] }),
    signOut: () => Promise.resolve(),
  },
}))
let loading: Promise<unknown> = Promise.resolve()
export async function opened(machine: Machine) {
  const within = <A extends unknown[], T>(work: (...args: A) => T) =>
    ((...args: A) => context.run(machine, () => work(...args))) as (...args: A) => T
  const loaded = loading.then(
    within(async () => {
      vi.resetModules()
      const { providePort } = await import('@orden/contracts')
      providePort('backend.web', {
        invoke: (command, args) => here().says(command, args) as Promise<never>,
      })
      const start = await import('./start.svelte')
      start.world.call = <T>(path: string, method?: string, body?: unknown) =>
        machine.call(path, method, body) as Promise<T>
      const { account } = await import('../../../accounts/src/api')
      const restored = account.restore()
      await (machine.line === 'up' ? restored : account.looked)
      start.startVault()
      const { ai } = await import('../store.svelte')
      const { plans } = await import('../local/status.svelte')
      const chatgpt = await import('../chatgpt')
      const complete = await import('../complete')
      return {
        account,
        ai,
        start,
        chatgpt,
        complete,
        plans,
        keys: await import('../keys'),
        moves: await import('../moves'),
      }
    }),
  )
  loading = loaded
  const { account, ai, chatgpt, complete, keys, plans, start, moves } = await loaded
  await within(() => ai.fresh())()
  const { vault } = start
  let left = Promise.resolve()
  const leaves = vault.left.bind(vault)
  vault.left = (...of) => (left = leaves(...of))
  const hears = within(() => {
    const { who } = machine
    if (account.token === who) return
    account.token = who
    account.user = who ? person(who) : null
  })
  machine.windows.push(hears)
  const user = {
    adds: within(async (kind: ProviderKind, key: string, name?: string, baseUrl?: string) => {
      const { id } = ai.add(kind)
      ai.update(id, { name: name ?? '', ...(baseUrl === undefined ? {} : { baseUrl }) })
      await keys.writeKey(id, key)
      await ai.written()
      return id
    }),
    addsCli: within(async () => {
      const { id, own } = ai.add('claude-code')
      await ai.written()
      if (own) machine.homes[nameIn(await ai.login(id)) ?? ''] = machine.pays
      return id
    }),
    signsInToPlan: within((id?: string) => chatgpt.signInToPlan(id)),
    signsOutOfPlan: within((id: string) => chatgpt.signOutOfPlan(id)),
    types: within((id: string, key: string) => keys.writeKey(id, key)),
    renames: within(async (id: string, name: string) => {
      ai.update(id, { name })
      await ai.written()
    }),
    addresses: within(async (id: string, baseUrl: string) => {
      ai.update(id, { baseUrl })
      await ai.written()
    }),
    moves: within(async (id: string, baseUrl: string, key: string) => {
      await keys.forgetKey(id)
      ai.update(id, { baseUrl })
      await keys.writeKey(id, key)
    }),
    removesKey: within((id: string) => keys.forgetKey(id)),
    removes: within(async (id: string) => {
      const key = keys.forgetKey(id).catch(() => undefined)
      ai.remove(id)
      await key
      await ai.written()
    }),
    signsOut: within(async (keep?: boolean) => {
      await Promise.all([account.signOut(keep ? 'deleted' : 'told'), left])
    }),
    signsIn: (who: string, server: Server) => {
      machine.who = who
      machine.server = server
    },
  }
  return {
    machine,
    vault,
    person: user,
    goesDeaf: () => machine.windows.splice(machine.windows.indexOf(hears), 1),
    reads: within((id: string) => keys.readSecret(id)),
    shown: () => ai.accounts,
    plan: within(async (id: string, kind: 'chatgpt' | 'claude-code') => {
      const { state, account } = await plans.check({ id, kind })
      return { state, account, home: ai.logins[id] }
    }),
    standing: (id: string) => plans.of(id),
    home: (id: string) => ai.logins[id],
    asks: within((id: string, kind: ProviderKind) => complete.signedIn({ id, kind, name: '', model: '' })),
    tokenOf: within((one: SignedIn) => complete.keyFor(one)),
    refused: (one: SignedIn) => chatgpt.planRefusal(one, 401, {}),
    seen: () => ai.seen,
    looks: within(() => ai.fresh()),
    refresh: within(() => vault.refresh()),
    removed: (who = 'u1') => tableOf(machine.shelf, who).removed,
    base: (who = 'u1') => tableOf(machine.shelf, who).base,
    served: () => machine.shelf.owner || null,
    movedTo: within((id: string) => moves.movedSince(id, 0)),
  }
}
export type Device = Awaited<ReturnType<typeof opened>>
export async function device(server: Server, accounts: Accounts = NONE, keys: Record<string, string> = {}) {
  const machine = new Machine(server)
  if (accounts !== NONE) machine.keep(accountsText(accounts))
  Object.assign(machine.ring, keys)
  return opened(machine)
}
