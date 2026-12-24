import { newEnvelope } from '@orden/pass/envelope'
import type { KdfParams } from '@orden/pass/kdf'
import { newKeyring, openWithPassword, withSigner } from '@orden/pass/keys'
import { jsonIn } from '@orden/pass/shape'
import type { Content, Envelope, Item, Vault } from '@orden/pass/types'
import { refOf, valueAfter, type Change, type Done, type ItemRow } from './local'
import type { KeyringRow, VaultRow, VersionRow } from './local'
import { removedVault } from './removed'
import type { Held, Put } from './rows'
import { envelopeOf, heldItem, heldWith, newId, nothingHeld, sealPuts, tombstoneOf, unlockedAll } from './rows'
import { replacedKept, rowsOn } from './rows'
import { errorOf, type PassApi, type PassCall, Refused } from './sync'
import type { SyncWorld } from './sync-world'
import { changedKeyring, metaOf, type DeviceRows } from './synced'
import type { TrustProblem } from './trust-problem'
import { newVaultRow } from './vault-made'

class MemoryRows implements DeviceRows {
  keyringRow: KeyringRow | null = null
  readonly vaultRows = new Map<string, VaultRow>()
  readonly itemRows = new Map<string, ItemRow>()
  readonly versionRows: VersionRow[] = []
  readonly meta = new Map<string, unknown>()
  keyring(): Promise<KeyringRow | null> {
    return Promise.resolve(structuredClone(this.keyringRow))
  }
  vaults(): Promise<VaultRow[]> {
    return Promise.resolve([...this.vaultRows.values()].map((one) => ({ ...one })))
  }
  items(): Promise<ItemRow[]> {
    return Promise.resolve([...this.itemRows.values()].map((one) => ({ ...one })))
  }
  item(vault: string, id: string): Promise<ItemRow | null> {
    const row = this.itemRows.get(refOf({ vault, id }))
    return Promise.resolve(row ? { ...row } : null)
  }
  versions(vault: string, id: string): Promise<VersionRow[]> {
    return Promise.resolve(
      this.versionRows
        .filter((one) => one.vault === vault && one.id === id)
        .map((one) => ({ ...one }))
        .reverse(),
    )
  }
  write(change: Change): void {
    if (change.keyring) this.keyringRow = structuredClone(change.keyring)
    for (const [key, value] of metaOf(change)) this.keep(key, valueAfter(this.meta.get(key), value))
    for (const row of change.vaults ?? []) this.vaultRows.set(row.id, { ...row })
    for (const row of change.items ?? []) this.itemRows.set(refOf(row), { ...row })
    for (const ref of change.dropVersions ?? []) {
      for (let index = this.versionRows.length - 1; index >= 0; index--) {
        const one = this.versionRows[index]
        if (one?.vault === ref.vault && one.id === ref.id) this.versionRows.splice(index, 1)
      }
    }
    for (const row of change.versions ?? []) {
      const same = this.versionRows.findIndex(
        (one) => one.vault === row.vault && one.id === row.id && one.rev === row.rev,
      )
      if (same >= 0) this.versionRows.splice(same, 1, { ...row })
      else this.versionRows.push({ ...row })
    }
  }
  read(key: string): Promise<unknown> {
    return Promise.resolve(structuredClone(this.meta.get(key) ?? null))
  }
  private keep(key: string, value: unknown): void {
    if (value === null) this.meta.delete(key)
    else this.meta.set(key, structuredClone(value))
  }
  change(key: string, make: (now: unknown) => unknown): Promise<void> {
    this.keep(key, make(structuredClone(this.meta.get(key))))
    return Promise.resolve()
  }
}
export class TestDevice {
  readonly rows = new MemoryRows()
  held: Held | null = null
  readonly problems: TrustProblem[] = []
  private queue: Promise<unknown> = Promise.resolve()
  constructor(private readonly kdf: KdfParams) {}
  get vaults(): Vault[] {
    return [...(this.held?.vaults.values() ?? [])].map((one) => one.vault)
  }
  get items(): Item[] {
    return [...(this.held?.items.values() ?? [])].map((one) => one.item)
  }
  private whole<T>(run: (held: Held | null) => Promise<Done<T>>): Promise<T> {
    const next = this.queue.then(async () => {
      await this.caughtUp()
      const { change = {}, answer } = await run(this.held)
      await this.write(change)
      return answer
    })
    this.queue = next.catch(() => undefined)
    return next
  }
  world(api: PassApi, account: string, email: string): SyncWorld {
    return {
      api,
      rows: this.rows,
      account,
      email,
      exclusive: (run) => this.whole(run),
      whole: (run) => this.whole(run),
      invited: () => undefined,
      distrusted: (problem) => {
        this.problems.push(problem)
      },
    }
  }
  async setup(password: string, name = 'Personal'): Promise<string> {
    const made = await newKeyring(password, this.kdf)
    this.held = nothingHeld(made.opened)
    await this.write({ keyring: { keyring: made.keyring, rev: 1, pending: true } })
    return await this.makeVault(name)
  }
  async makeVault(name: string, id?: string): Promise<string> {
    const row = await newVaultRow(this.mustHold().opened, { name }, id)
    await this.write({ vaults: [row] })
    return row.id
  }
  async unlock(password: string): Promise<boolean> {
    const was = this.rows.keyringRow
    if (!was) return false
    try {
      const { keyring, opened } = await withSigner(was.keyring, await openWithPassword(was.keyring, password))
      if (keyring !== was.keyring) await this.write(changedKeyring(was, keyring))
      const { opens, change } = await unlockedAll(this.rows, opened)
      this.rows.write(change)
      this.held = opens
      return true
    } catch {
      return false
    }
  }
  lock(): void {
    this.held = null
  }
  async create(vault: string, content: Content): Promise<string> {
    const id = newId()
    await this.put({ vault, id, envelope: newEnvelope(content, Date.now()), fresh: true })
    return id
  }
  async change(id: string, next: (envelope: Envelope) => Envelope): Promise<void> {
    await this.caughtUp()
    const item = this.item(id)
    await this.put({ vault: item.vault, id, envelope: next(envelopeOf(item)) })
  }
  async remove(id: string): Promise<void> {
    await this.caughtUp()
    const { row } = heldItem(this.mustHold(), id)
    await this.write({ items: [tombstoneOf(row, Date.now())], dropVersions: [row] })
  }
  async removeVault(id: string): Promise<void> {
    await this.write(await removedVault(this.rows, this.mustHold(), id))
  }
  async move(id: string, vault: string): Promise<void> {
    await this.caughtUp()
    await this.put({ vault, id, envelope: envelopeOf(this.item(id)) })
  }
  item(id: string): Item {
    return heldItem(this.mustHold(), id).item
  }
  vaultNamed(name: string): Vault {
    const vault = this.vaults.find((one) => one.name === name)
    if (!vault) throw new Error(`no vault ${name}`)
    return vault
  }
  pending(): ItemRow[] {
    return [...this.rows.itemRows.values()].filter((one) => one.pending)
  }
  private async caughtUp(): Promise<void> {
    if (!this.held) return
    this.held = await heldWith(this.held, await rowsOn(this.rows))
    this.rows.write(await replacedKept(this.rows, this.held))
  }
  private mustHold(): Held {
    if (!this.held) throw new Error('locked')
    return this.held
  }
  private async put(put: Put): Promise<void> {
    await this.write((await sealPuts(this.rows, this.mustHold(), [put])).change)
  }
  private async write(change: Change): Promise<void> {
    this.rows.write(change)
    this.held &&= await heldWith(this.held, change)
  }
}
export function fetchCall(fetcher: (request: Request) => Promise<Response>, base: string, token: string): PassCall {
  return async (path, method, body) => {
    const headers: Record<string, string> = { authorization: `Bearer ${token}` }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const response = await fetcher(
      new Request(`${base}${path}`, {
        method: method ?? (body === undefined ? 'GET' : 'POST'),
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
    const parsed = jsonIn(await response.text())
    if (!response.ok) {
      const said = errorOf(parsed) || `request failed (${String(response.status)})`
      throw new Refused(response.status, said, parsed)
    }
    return parsed
  }
}
