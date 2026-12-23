import { unawaited } from '@orden/contracts'
import { forget, isNative, isRecord, log, keep, parsed, stored, storedText } from '../../platform/src/api'
import { type Account, type Accounts, accountsOf } from './accounts'
import { activated, activeOf, actives, added, defaulted, defaultOf, including } from './accounts'
import { isActive, migrated, NONE, removed, resolve, updated, used } from './accounts'
import { type Vendor, vendors } from './accounts'
import { accountName, vendorName } from './account-words'
import { COPY, hearChanges, readKept, STALE, writeKept } from './accounts-file'
import { transcribersAre } from './hears'
import { accountsAre } from './switching'
import { type Provider, type ProviderKind, transcribes, usable } from './providers'
import { stuck } from './stuck'
import { ordered } from './vault/merge'
import { noted } from './vault/removed'
import { at, baseKey, type Change, earlier, type Edit, joined, loginsOf, SERVED } from './vault/shelf'
import { settled, type Shelf, shelfIn, shelfText, tableOf } from './vault/shelf'

const EARLIER = 'orden:ai'
const MOVED = 'orden:ai-moved'
export type Feature = 'ask' | 'block' | 'rewrite'
export const FEATURES: readonly { id: Feature; label: string }[] = [
  { id: 'ask', label: 'Ask' },
  { id: 'block', label: 'AI block' },
  { id: 'rewrite', label: 'Rewrite' },
]
function isStale(error: unknown): boolean {
  return error === STALE || (error instanceof Error && error.message === STALE)
}
function parsedText(text: string | null): Shelf | null {
  const kept = parsed(text)
  return isRecord(kept) && Array.isArray(kept.accounts) ? shelfIn(kept) : null
}
const unread = (error: unknown) => log('warn', `ai accounts: could not read the kept accounts: ${String(error)}`)
class Ai {
  state = $state.raw<Accounts>(NONE)
  logins = $state.raw<Record<string, string>>({})
  seen = $state.raw<Record<string, string>>({})
  readonly accounts = $derived<Account[]>(this.state.accounts)
  readonly providers = $derived<Provider[]>(actives(this.state))
  readonly vendors = $derived<Vendor[]>(vendors(this.state))
  readonly uses = $derived<Record<string, Vendor>>(this.state.uses)
  readonly defaultVendor = $derived<Vendor>(this.state.defaultVendor)
  readonly defaultAccount = $derived<Account | null>(defaultOf(this.state))
  readonly chosen = $derived(this.firstThat(usable))
  readonly ready = $derived(this.chosen !== null)
  readonly transcriber = $derived(this.firstThat(transcribes))
  private kept: Shelf = earlier(NONE)
  private shelf: Shelf = this.kept
  private shown = ''
  private pending: readonly Change[] = []
  private onDisk: string | null = null
  private stamp = ''
  private synced: Promise<void> | null = null
  private writing: Promise<void> = Promise.resolve()
  private local = new Set<() => void>()
  private firstThat(test: (one: Provider) => boolean): Provider | null {
    const all = [activeOf(this.state, this.state.defaultVendor), ...actives(this.state)]
    return all.find((one): one is Account => !!one && test(one)) ?? null
  }
  onLocalChange(listener: () => void): () => void {
    this.local.add(listener)
    return () => this.local.delete(listener)
  }
  get owner(): string {
    return this.shelf.owner
  }
  get names(): Record<string, string> {
    return tableOf(this.shelf).names
  }
  async login(id: string): Promise<string> {
    if (!this.logins[id]) await this.fresh()
    const login = this.logins[id]
    if (!login) throw new Error(`${id} is not an account`)
    return login
  }
  provider(id: string): Provider | null {
    return resolve(this.state, id)
  }
  accountsOf(vendor: Vendor): Account[] {
    return accountsOf(this.state, vendor)
  }
  isActive(id: string): boolean {
    return isActive(this.state, id)
  }
  providerFor(feature: Feature): Provider | null {
    const picked = this.state.uses[feature]
    const found = picked ? resolve(this.state, picked) : null
    return found && usable(found) ? found : this.chosen
  }
  restore() {
    this.kept = parsedText(storedText(COPY)) ?? earlier(migrated(stored(EARLIER)))
    this.show()
    this.synced ??= this.sync()
  }
  private async sync(): Promise<void> {
    try {
      const served = storedText(SERVED)
      const known = await this.reread()
      const brought = known && storedText(MOVED) === null ? earlier(migrated(stored(EARLIER))) : null
      await this.write((shelf) => (brought ? at(shelf, shelf.owner, (one) => joined(one, tableOf(brought))) : shelf))
      keep(MOVED, '1')
      if (served !== null) for (const key of [baseKey(served), SERVED]) forget(key)
    } catch (error) {
      unread(error)
    }
    this.took()
    unawaited(
      hearChanges(() => void this.fresh().catch(unread)).catch((error: unknown) =>
        log('warn', `ai accounts: could not hear changes to the kept accounts: ${String(error)}`),
      ),
    )
  }
  private async reread(): Promise<boolean> {
    const { text, stamp } = await readKept()
    this.stamp = stamp
    this.onDisk = text
    const read = parsedText(text)
    if (read) this.kept = read
    return read !== null
  }
  private show() {
    this.shelf = this.pending.reduce((shelf, make) => make(shelf), this.kept)
    const table = tableOf(this.shelf)
    const { accounts, names, logins, base } = table
    const shown = ordered([accounts, names, logins, base?.seen])
    if (shown === this.shown) return
    this.shown = shown
    this.state = accounts
    this.logins = loginsOf(table)
    this.seen = base?.seen ?? {}
    if (accounts.accounts.some(stuck)) void import('./mend').then(({ mend }) => mend(this, this.state))
  }
  private took() {
    this.show()
    if (isNative) keep(COPY, shelfText(this.kept))
  }
  private async write(make: Change): Promise<Shelf> {
    for (;;) {
      const next = settled(this.kept, make(this.kept))
      const text = shelfText(next)
      try {
        if (text !== this.onDisk) this.stamp = await writeKept(text, this.stamp)
        this.onDisk = text
        this.kept = next
        return next
      } catch (error) {
        if (!isStale(error)) throw error
        await this.reread()
      }
    }
  }
  change(make: Change): Promise<Shelf> {
    this.pending = [...this.pending, make]
    this.show()
    const before = this.writing
    const done = (async () => {
      await this.synced
      await before
      try {
        return await this.write(make)
      } finally {
        this.pending = this.pending.slice(1)
        this.took()
      }
    })()
    this.writing = done.then(
      () => undefined,
      () => undefined,
    )
    return done
  }
  private changed(make: Edit) {
    const { owner } = this
    const change: Change = (shelf) => at(shelf, owner, make)
    void this.change(change).catch((error: unknown) => {
      log('warn', `ai accounts: could not keep the accounts: ${String(error)}`)
      this.kept = settled(this.kept, change(this.kept))
      this.took()
    })
    for (const one of this.local) one()
  }
  private edited(id: string, make: (state: Accounts, id: string) => Accounts) {
    this.changed((table, now) => ({ ...table, accounts: make(table.accounts, now(id)) }))
  }
  async written(): Promise<void> {
    await this.writing
  }
  async fresh(): Promise<Shelf> {
    await this.synced
    const read = this.writing.then(async () => {
      await this.reread()
      this.took()
    })
    this.writing = read.then(
      () => undefined,
      () => undefined,
    )
    await read
    return this.kept
  }
  use(feature: Feature, id: string) {
    this.edited(id, (state, its) => used(state, feature, its))
  }
  add(kind: ProviderKind): Account {
    const { account } = added(this.state, kind, crypto.randomUUID().slice(0, 13))
    this.changed((table) => ({
      ...table,
      accounts: including(table.accounts, account),
      removed: noted(table, 'accounts', account.id, false),
    }))
    return account
  }
  update(id: string, change: Partial<Omit<Account, 'id' | 'kind' | 'own'>>) {
    this.edited(id, (state, its) => updated(state, its, change))
  }
  remove(id: string) {
    this.changed((table, now) => ({
      ...table,
      accounts: removed(table.accounts, now(id)),
      removed: noted(table, 'accounts', now(id), true),
    }))
  }
  activate(id: string) {
    this.edited(id, activated)
  }
  setDefault(id: string) {
    this.edited(id, defaulted)
  }
}
export const ai = new Ai()
transcribersAre(() => ai.transcriber)
accountsAre(
  () =>
    ai.vendors.flatMap((vendor) => {
      const mine = ai.accountsOf(vendor)
      if (mine.length < 2) return []
      const provider = vendorName(vendor, ai.accounts)
      return mine.map((one) => ({
        id: one.id,
        label: `${provider}, ${accountName(one)}`,
        active: ai.isActive(one.id),
      }))
    }),
  (id) => {
    ai.activate(id)
  },
)
ai.restore()
void import('./vault/start.svelte')
  .then((one) => one.startVault())
  .catch((error: unknown) => log('warn', `ai vault: could not start: ${String(error)}`))
