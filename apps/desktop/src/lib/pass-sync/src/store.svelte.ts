import { openBytes, sealBytes, WrongSecret } from '@orden/pass/crypto'
import { pinIn } from '@orden/pass/device'
import { newEnvelope } from '@orden/pass/envelope'
import { exportCsv, exportJson, sealExport } from '@orden/pass/export'
import type { Imported } from '@orden/pass/import/types'
import { kdfParamsIn, PASSWORD_KDF, PIN_KDF, type KdfParams } from '@orden/pass/kdf'
import type { Keyring, Way } from '@orden/pass/keyring'
import type { Opened } from '@orden/pass/keys'
import {
  changePassword,
  isOldPasswordSeal,
  newKeyring,
  newRecovery,
  openedWith,
  openWithPassword,
  openWithRecovery,
  withSigner,
} from '@orden/pass/keys'
import { activeLogins } from '@orden/pass/monitor'
import type { Content, Envelope, Folder, Item, Role, Vault, VaultMeta } from '@orden/pass/types'
import type { Invite, Member, MemberState } from '@orden/pass/wire'
import { rank } from '@orden/pass/urls'
import { onceLoaded, pressLoaded, providePort, unawaited } from '@orden/contracts'
import { untrack } from 'svelte'
import { account } from '../../accounts/src/api'
import { message } from '../../ui-kit/src/api'
import { deviceSays } from '../../owner-check/src/api'
import { Relock } from '../../protect/src/api'
import { passOn } from '../../gates/src/api'
import { followed, forget, Kept, quietly, storedText, whenQuiet, windows } from '../../platform/src/api'
import { adoptedChange } from './adopt'
import type { AliasAccount } from './alias-account'
import type { Picked } from './attachments'
import { copySecret } from './clipboard'
import { DeviceLock } from './device-lock.svelte'
import { deviceRows } from './device-rows'
import type { FileApi } from './file-api'
import { refusedUploads } from './file-queue'
import * as changes from './item-changes'
import type { Change, Done, KeyringRow } from './local'
import { inPassTurn, passVersion, readKeyring, settled } from './local'
import { keptWithin, overLimit } from './limits'
import { ownVaults } from './own-vaults'
import { removedItems, removedVault } from './removed'
import type { Held, HeldVaults } from './rows'
import { editableItems, envelopeOf, heldItem, heldVault, heldWith, metaOf, newId } from './rows'
import { nothingHeld, openedAll, replacedKept, rowsOn, unlockedAll } from './rows'
import { movedHere, openedHere, sealedHere } from './sealed-here'
import { Session } from './session'
import { SETTINGS_KEY, settingsIn, type LockWay, type PassSettings } from './settings'
import { codeOf, confirmedPerson, type Person } from './people'
import {
  acceptedInvite,
  type Backfilled,
  confirmedMember,
  emailOf,
  handedOn,
  invitedMeta,
  invitedState,
  type InvitedRole,
  keysRenewed,
  memberPerson,
  personFor,
  removedMember,
  roleGiven,
  type Sharing,
  trustBackfilled,
} from './share'
import type { Signed } from './share-call'
import { mayHandOn, mayManage, vaultForNew } from './share-rules'
import { accountKeyringOf, changedKeyring, supersededMeta, supersededOf } from './synced'
import { trustWords, type TrustProblem } from './trust-problem'
import { changedVaultRow, newVaultRow } from './vault-made'
import { useNativeStretcher } from './stretcher'

export type { LockWay, PassSettings } from './settings'
export type Sealer = (plain: Uint8Array | string) => Promise<Uint8Array<ArrayBuffer>>
export type PassState = 'loading' | 'new' | 'locked' | 'open'
export interface Unlock {
  password?: string
  pin?: string
  device?: true
  recovery?: string
}
const LEFT_BEHIND = 'orden:pass-left-behind'
const aliasLive = onceLoaded(() => import('./alias-live'), 'pressed')
const ALIAS_ON = 'The alias service could not be reached.'
const CATCH_UP = 300
const CATCH_UP_BY = 2_000
let kdf: KdfParams = PASSWORD_KDF
let pinKdf: KdfParams = PIN_KDF
export function configurePass(given: { kdf?: KdfParams; pinKdf?: KdfParams }): void {
  kdf = given.kdf ?? PASSWORD_KDF
  pinKdf = given.pinKdf ?? PIN_KDF
}
interface OpenDoor {
  at: 'open'
  overLimit: string | null
  vaults: Vault[]
  items: Item[]
  mustChangePassword: boolean
}
type Door = OpenDoor | { at: Exclude<PassState, 'open'> }
const NO_VAULTS: Vault[] = []
const NO_ITEMS: Item[] = []
function files(): Promise<typeof import('./attachments')> {
  return import('./attachments')
}
async function signed(): Promise<Signed> {
  return (await import('./share-call')).signedSharing()
}
async function keyringNow(): Promise<KeyringRow> {
  const row = await readKeyring()
  if (!row) throw new Error('pass: Pass is not set up on this device')
  return row
}
function inPlace<T>(was: T[], now: T[]): T[] {
  return was.length === now.length && was.every((one, at) => one === now[at]) ? was : now
}
const EXPORT_ENDS = { sealed: '.sealed.json', json: '.json', csv: '.csv' }
function exportName(format: keyof typeof EXPORT_ENDS): string {
  return `orden-pass-${new Date().toISOString().slice(0, 10)}${EXPORT_ENDS[format]}`
}
export class PassStore {
  #door = $state.raw<Door>({ at: 'loading' })
  readonly #open = $derived(this.#door.at === 'open' ? this.#door : null)
  readonly state = $derived(this.#door.at)
  readonly vaults = $derived(this.#open?.vaults ?? NO_VAULTS)
  readonly items = $derived(this.#open?.items ?? NO_ITEMS)
  readonly overLimit = $derived(this.#open?.overLimit ?? null)
  readonly mustChangePassword = $derived(this.#open?.mustChangePassword ?? false)
  private readonly kept = new Kept(SETTINGS_KEY, settingsIn)
  private readonly device = new DeviceLock((way) => {
    if (this.settings.lock !== way) this.setSetting('lock', way)
  })
  readonly pinTries = $derived(this.device.pinTries)
  readonly canDevice = $derived(this.device.canDevice)
  readonly canPin = $derived(this.device.canPin)
  superseded = $state.raw<readonly Way[]>([])
  leftBehind = $state(storedText(LEFT_BEHIND) === '1')
  error = $state<string | null>(null)
  conflict = $state(false)
  trustProblem = $state<string | null>(null)
  fileSource: () => Promise<FileApi | null> = async () => (await files()).accountFiles()
  synced: () => Promise<void> = () => Promise.resolve()
  private heardFor = $state<string | null>(null)
  private watchingAccount = false
  private queue: Promise<void> = Promise.resolve()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- who is listening; nothing renders from it
  private readonly listeners = new Set<() => void>()
  private session = new Session()
  private readonly relock = new Relock(
    'orden:pass-lock',
    () => this.settings.relockAfter,
    (_, machineLeft) => this.shut(machineLeft),
  )
  get settings(): PassSettings {
    return this.kept.value
  }
  async start(): Promise<void> {
    const [keyring] = await Promise.all([readKeyring(), this.device.start()])
    this.superseded = await supersededOf(deviceRows)
    this.relock.watch()
    if (this.#open) return
    this.#door = { at: keyring ? 'locked' : this.waitsForAccount() ? 'loading' : 'new' }
    this.watchAccount()
  }
  waitsForAccount(): boolean {
    if (!passOn()) return false
    if (account.restoring) return true
    if (account.user) return this.heardFor !== account.user.id
    return !!account.signIn && !account.guest
  }
  accountHeard(id: string | null): void {
    this.heardFor = id
  }
  private watchAccount(): void {
    if (this.watchingAccount) return
    this.watchingAccount = true
    $effect.root(() => {
      $effect(() => {
        const waiting = this.waitsForAccount()
        const state = this.state
        untrack(() => {
          if (state === 'loading' || state === 'new') this.#door = { at: waiting ? 'loading' : 'new' }
        })
      })
    })
  }
  async setup(password: string): Promise<string> {
    const made = await newKeyring(password, kdf)
    await this.told(
      this.turn(async () => {
        if (await readKeyring()) throw new Error('pass: Pass is already set up on this device')
        const row = await newVaultRow(made.opened, { name: 'Personal', color: 'purple', icon: 'home' })
        return {
          change: { keyring: { keyring: made.keyring, rev: 1, pending: true }, vaults: [row] },
          opens: nothingHeld(made.opened),
          answer: undefined,
        }
      }),
    )
    return made.recovery
  }
  async unlock(way: Unlock): Promise<boolean> {
    this.error = null
    const session = this.opened
    try {
      const keyring = (await readKeyring())?.keyring
      const found = keyring ? await this.openedBy(keyring, way) : null
      if (!found) return false
      const done = await this.turn(async () => {
        const row = await readKeyring()
        if (row?.keyring.pub !== found.pair.pub || session.aborted) return { answer: null }
        const { opened, change } = await this.signedKeyring(row, found.root, way.password)
        const all = await unlockedAll(deviceRows, opened)
        const byRecovery = way.recovery !== undefined
        const meta = [...(all.change.meta ?? []), ...(change.meta ?? []), supersededMeta([])]
        return { change: { ...all.change, ...change, meta }, opens: all.opens, byRecovery, answer: change }
      })
      if (!done || session.aborted) return false
      if (done.keyring) this.changed()
      return true
    } catch (error) {
      if (!(error instanceof WrongSecret)) this.error = message(error, 'Pass could not be opened.')
      return false
    }
  }
  distrusted(problem: TrustProblem): void {
    this.trustProblem = trustWords(problem)
  }
  async backfillTrust(): Promise<Backfilled> {
    try {
      return await trustBackfilled(await this.sharing())
    } catch {
      return { changed: false, whole: false }
    }
  }
  async renewKeys(): Promise<boolean> {
    const sharing = await this.sharing().catch(() => null)
    return sharing !== null && (await keysRenewed(sharing))
  }
  get opened(): AbortSignal {
    return this.session.signal
  }
  lock(): void {
    this.relock.lock()
  }
  sealer(): Sealer {
    const { root } = this.held().opened
    return (plain) => sealBytes(root, plain, 'local', 'draft')
  }
  unsealed(sealed: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
    return openBytes(this.held().opened.root, sealed, 'local', 'draft')
  }
  private shut(machineLeft = false): void {
    unawaited(this.session.end(this.queue, machineLeft))
    this.session = new Session()
    if (!this.#open) return
    this.#door = { at: 'locked' }
  }
  async useLock(way: LockWay, pin?: string): Promise<boolean> {
    const { opened } = this.held()
    if (way === 'password') {
      await this.device.forget()
      return true
    }
    if (way === 'pin' ? !this.canPin : !this.canDevice) return false
    if (way === 'pin' && (pin === undefined || pinIn(pin) === null)) return false
    if (way === 'device' && !(await deviceSays('Unlock Pass'))) return false
    try {
      await this.device.keep(opened.root, way === 'pin' ? pin : undefined, pinKdf)
      return true
    } catch (error) {
      this.error = message(error, 'This device could not keep the key.')
      return false
    }
  }
  async changePassword(old: string, password: string): Promise<boolean> {
    if (password === '') return false
    const { mustChangePassword } = this
    const done = await this.serial(async ({ opened }) => {
      if (!mustChangePassword && !(await this.confirmPassword(old))) return { answer: false }
      const now = await keyringNow()
      return { change: changedKeyring(now, await changePassword(now.keyring, opened, password, kdf)), answer: true }
    })
    if (done && this.#open) this.#door = { ...this.#open, mustChangePassword: false }
    return done
  }
  async newRecovery(password: string): Promise<string | null> {
    const shown = this.opened
    return await this.serial(async ({ opened }) => {
      if (!(await this.confirmPassword(password))) return { answer: null }
      const now = await keyringNow()
      const made = await newRecovery(now.keyring, opened)
      if (shown.aborted) throw new Error('pass: Pass is locked')
      return { change: changedKeyring(now, made.keyring), answer: made.recovery }
    })
  }
  async confirmPassword(password: string): Promise<boolean> {
    const row = await readKeyring()
    return row !== null && (await this.openedByPassword(row.keyring, password)) !== null
  }
  async hibpKey(): Promise<string> {
    return (await openedHere(this.held().opened, 'hibp')) ?? ''
  }
  async setHibpKey(key: string): Promise<void> {
    await this.changing(async ({ opened }) => ({ meta: [await sealedHere(opened, 'hibp', key.trim())] }))
  }
  async aliasProvider(): Promise<AliasAccount | null> {
    const text = await openedHere(this.held().opened, 'alias')
    return text === null ? null : (await import('./alias-account')).aliasAccountIn(text)
  }
  async setAliasProvider(account: AliasAccount | null): Promise<void> {
    const key = account?.key.trim() ?? ''
    const text = account && key !== '' ? JSON.stringify({ ...account, key }) : ''
    await this.changing(async ({ opened }) => ({ meta: [await sealedHere(opened, 'alias', text)] }))
  }
  attach(id: string, picked: Picked): Promise<Item> {
    return this.serial((held) => changes.attached(held, id, picked))
  }
  detach(id: string, file: string): Promise<Item> {
    return this.serial((held) => changes.detached(held, id, file))
  }
  async fileBytes(id: string, file: string): Promise<Uint8Array<ArrayBuffer>> {
    const held = this.held()
    const { key: itemKey, item } = heldItem(held, id)
    const attachment = item.attachments.find((one) => one.id === file)
    if (!attachment) throw new Error('pass: no such file')
    const others = [...held.places.values()].filter(({ row }) => row.id === id && row.vault !== item.vault)
    const vaults = [item.vault, ...others.map(({ row }) => row.vault)]
    return await (await files()).openedAttachment({ id, itemKey }, vaults, attachment, this.fileSource)
  }
  refusedFiles(id: string): Promise<ReadonlyMap<string, string>> {
    return refusedUploads(deviceRows, id)
  }
  createVault(meta: Partial<VaultMeta>): Promise<Vault> {
    return this.serial(async (held) => {
      const row = await newVaultRow(held.opened, meta)
      const change = { vaults: [row] }
      return { change, answer: heldVault(await heldWith(held, change), row.id).vault }
    })
  }
  updateVault(id: string, meta: Partial<Omit<VaultMeta, 'folders'>>): Promise<void> {
    return this.changeVault(id, () => meta)
  }
  changeFolders(id: string, change: (folders: Folder[]) => Folder[]): Promise<void> {
    return this.changeVault(id, ({ folders }) => ({ folders: change(folders) }))
  }
  private changeVault(id: string, make: (now: Vault) => Partial<VaultMeta>): Promise<void> {
    return this.changing(async (held) => {
      const box = heldVault(held, id, mayManage)
      return { vaults: [await changedVaultRow(box, make(box.vault))] }
    })
  }
  async deleteVault(id: string): Promise<void> {
    const owned = this.vaults.some((vault) => vault.id === id && mayHandOn(vault))
    const inside = (item: Item) => owned && item.vault === id
    const mayGo = await this.aliasesStopped(inside)
    await this.changing((held) => {
      if ([...held.items.values()].some(({ item }) => inside(item) && !mayGo(item))) throw new Error(ALIAS_ON)
      return removedVault(deviceRows, held, id)
    })
    if (this.settings.defaultVault === id) this.setSetting('defaultVault', null)
  }
  moveAll(from: string, to: string): Promise<void> {
    return this.changing((held) => changes.movedItems(held, (item) => item.vault === from, to, null))
  }
  vaultForNew(wanted: string | null = null): string | null {
    return vaultForNew(this.vaults, wanted, this.settings.defaultVault)
  }
  create(vault: string | null, content: Content, folder: string | null = null, id = newId()): Promise<Item> {
    return this.serial((held) => {
      if (held.items.has(id))
        return changes.changedItem(held, id, (item) => ({ content, ...(item.vault === vault && { folder }) }))
      const envelope = { ...newEnvelope(content, Date.now()), folder }
      return changes.putNew(held, vault, { id, envelope, fresh: true })
    })
  }
  update(id: string, make: (now: Content) => Content): Promise<Item> {
    return this.serial((held) => changes.changedItem(held, id, ({ content }) => ({ content: make(content) })))
  }
  duplicate(id: string): Promise<Item> {
    const { item } = heldItem(this.held(), id)
    const content = { ...item.content, title: `Copy of ${item.content.title}` }
    const vault = this.vaultForNew(item.vault)
    return this.create(vault, content, vault === item.vault ? item.folder : null)
  }
  async trash(ids: string[]): Promise<void> {
    const at = Date.now()
    await this.changeAll(ids, (now) => (now.trashed === null ? { trashed: at } : null))
  }
  async restore(ids: string[]): Promise<void> {
    await this.changeAll(ids, (now) => (now.trashed === null ? null : { trashed: null }))
  }
  remove(ids: string[]): Promise<void> {
    return this.removeThose((item) => ids.includes(item.id))
  }
  emptyTrash(): Promise<void> {
    return this.removeThose((item) => item.trashed !== null)
  }
  private async aliasesStopped(which: (item: Item) => boolean): Promise<(item: Item) => boolean> {
    return await (await pressLoaded(aliasLive)).stoppedBeforeGone(this.items.filter(which))
  }
  private async removeThose(which: (item: Item) => boolean): Promise<void> {
    const mayGo = await this.aliasesStopped(which)
    const stayed = await this.serial(async (held) => {
      const those = editableItems(held).filter((one) => which(one.item))
      const going = those.filter((one) => mayGo(one.item)).map((one) => one.row)
      return { change: await removedItems(deviceRows, held, going), answer: those.length - going.length }
    })
    if (stayed) throw new Error(ALIAS_ON)
  }
  move(ids: string[], vault: string, folder: string | null = null): Promise<void> {
    return this.changing((held) => changes.movedItems(held, (item) => ids.includes(item.id), vault, folder))
  }
  async pin(id: string, on: boolean): Promise<void> {
    await this.changeAll([id], (now) => (now.pinned === on ? null : { pinned: on }))
  }
  async monitor(id: string, on: boolean): Promise<void> {
    await this.changeAll([id], (now) => (now.monitored === on ? null : { monitored: on }))
  }
  used(id: string): void {
    const at = Date.now()
    void this.changeAll([id], () => ({ used: at })).catch(quietly)
  }
  async history(id: string): Promise<Item[]> {
    return await changes.historyOf(this.held(), id)
  }
  restoreVersion(id: string, rev: number): Promise<Item> {
    return this.serial((held) => changes.versionBack(held, id, rev))
  }
  clearHistory(id: string): Promise<void> {
    return this.changing((held) => changes.historyCleared(held, id))
  }
  setSetting<K extends keyof PassSettings>(key: K, value: PassSettings[K]): void {
    this.kept.change((now) => ({ ...now, [key]: value }))
  }
  copy(text: string): Promise<boolean> {
    return copySecret(text, this.settings.clipboardClear)
  }
  importItems(imported: Imported, into: string): Promise<changes.Brought> {
    return this.serial((held) => changes.importedItems(held, imported, into))
  }
  async exportAll(
    password: string,
    format: keyof typeof EXPORT_ENDS,
    passphrase?: string,
  ): Promise<{ name: string; text: string } | null> {
    if (!(await this.confirmPassword(password))) return null
    const name = exportName(format)
    const own = ownVaults(this.vaults, this.items)
    if (format === 'csv') {
      return { name, text: exportCsv(own.flatMap(({ items }) => items).map(envelopeOf)) }
    }
    const json = exportJson(
      own.map(({ vault, items }) => ({ meta: { ...metaOf(vault), people: undefined }, items: items.map(envelopeOf) })),
    )
    if (format === 'json') return { name, text: json }
    if (!passphrase) throw new Error('pass: a sealed export needs a passphrase')
    return { name, text: await sealExport(json, passphrase, kdf) }
  }
  matching(url: string): Item[] {
    return activeLogins(this.items)
      .map((item) => ({
        item,
        best: item.content.websites.map((website) => rank(website, url)).reduce((high, one) => Math.max(high, one), 0),
      }))
      .filter((one) => one.best > 0)
      .sort((a, b) => b.best - a.best || (b.item.used ?? 0) - (a.item.used ?? 0))
      .map((one) => one.item)
  }
  async members(vault: string): Promise<Member[]> {
    return await (await signed()).api.members(vault)
  }
  async person(email: string): Promise<Person> {
    return await personFor(await this.sharing(), email)
  }
  async memberPerson(member: Member): Promise<Person> {
    return await memberPerson(await this.sharing(), member)
  }
  async codesMatch(person: Person): Promise<Person> {
    return await confirmedPerson(deviceRows, person)
  }
  invite(vault: string, person: Person, role: InvitedRole): Promise<MemberState> {
    return this.shared((sharing) => invitedState(sharing, vault, person, role))
  }
  confirmMember(vault: string, person: Person, role: Role): Promise<void> {
    return this.shared((sharing) => confirmedMember(sharing, vault, person, role))
  }
  setRole(vault: string, email: string, role: InvitedRole): Promise<void> {
    return this.shared((sharing) => roleGiven(sharing, vault, email, role))
  }
  removeMember(vault: string, email: string): Promise<void> {
    return this.shared((sharing) => removedMember(sharing, vault, email))
  }
  async leave(vault: string): Promise<void> {
    if (this.vaults.find((one) => one.id === vault)?.role === 'owner') {
      throw new Error('pass: the owner hands the vault on before leaving it')
    }
    const { api, email } = await signed()
    await api.removeMember(vault, email)
    await this.synced()
  }
  transfer(vault: string, email: string): Promise<void> {
    return this.shared((sharing) => handedOn(sharing, vault, email))
  }
  acceptInvite(invite: Invite): Promise<void> {
    return this.shared((sharing) => acceptedInvite(sharing, invite))
  }
  async declineInvite(vault: string): Promise<void> {
    await (await signed()).api.decline(vault)
    await this.synced()
  }
  async inviterCode(invite: Invite): Promise<string | null> {
    return invite.fromKey ? await codeOf(invite.fromKey) : null
  }
  async deletedElsewhere(): Promise<Item[]> {
    return await changes.deletedItems(this.held())
  }
  restoreDeleted(item: Item): Promise<Item> {
    return this.serial((held) => changes.deletedBack(held, item, this.vaultForNew(item.vault)))
  }
  async inviteMeta(invite: Invite): Promise<VaultMeta | null> {
    return await invitedMeta(this.held(), invite)
  }
  onLocalChange(run: () => void): () => void {
    this.listeners.add(run)
    return () => this.listeners.delete(run)
  }
  exclusive<T>(run: (held: HeldVaults | null) => Promise<Done<T>>): Promise<T> {
    return this.turn(run, false)
  }
  whole<T>(run: (held: Held | null) => Promise<Done<T>>): Promise<T> {
    return this.turn(run)
  }
  async catchUp(): Promise<void> {
    await this.turn(() => Promise.resolve({ answer: undefined }))
  }
  async adoptAccountPass(password: string): Promise<boolean> {
    const done = await this.told(
      this.turn(async (now) => {
        const account = await accountKeyringOf(deviceRows)
        const opened = account && (await this.openedByPassword(account.keyring, password))
        const held = opened && (now ?? (await this.openedLocally(password)))
        if (!held) return { answer: false }
        const change = await adoptedChange(deviceRows, held, account, opened, 'From this device')
        const meta = [...(change.meta ?? []), ...(await movedHere(held.opened, opened))]
        return { change: { ...change, meta }, opens: nothingHeld(opened), answer: true }
      }),
    )
    if (!done) return false
    this.conflict = false
    await this.device.forget()
    return true
  }
  private async openedByPassword(keyring: Keyring, password: string): Promise<Opened | null> {
    try {
      return await openWithPassword(keyring, password)
    } catch (error) {
      if (error instanceof WrongSecret) return null
      throw error
    }
  }
  private async openedLocally(password: string): Promise<Held | null> {
    const row = await readKeyring()
    const opened = row ? await this.openedByPassword(row.keyring, password) : null
    return opened && (await openedAll(deviceRows, opened))
  }
  private async sharing(): Promise<Sharing> {
    const held = this.held()
    const { api, email } = await signed()
    return { api, held, rows: deviceRows, email: emailOf(email) }
  }
  private async shared<T>(run: (sharing: Sharing) => Promise<T>): Promise<T> {
    const done = await run(await this.sharing())
    await this.synced()
    return done
  }
  private async signedKeyring(
    row: KeyringRow,
    root: Opened['root'],
    password: string | undefined,
  ): Promise<{ opened: Opened; change: Change }> {
    const { keyring } = row
    const signing = await withSigner(keyring, await openedWith(keyring, root))
    const old =
      password !== undefined && isOldPasswordSeal(keyring) && (await this.openedByPassword(keyring, password)) !== null
    const resealed = old
      ? await changePassword(signing.keyring, signing.opened, password, kdfParamsIn(keyring.password) ?? kdf)
      : signing.keyring
    return { opened: signing.opened, change: resealed === keyring ? {} : changedKeyring(row, resealed) }
  }
  private serial<T>(run: (held: Held) => Promise<Done<T>>): Promise<T> {
    return this.told(
      this.turn(async (held) => {
        if (!held) throw new Error('pass: Pass is locked')
        const done = await run(held)
        if (done.change) keptWithin(held, done.change)
        return done
      }),
    )
  }
  private changing(run: (held: Held) => Promise<Change>): Promise<void> {
    return this.serial(async (held) => ({ change: await run(held), answer: undefined }))
  }
  private told<T>(next: Promise<T>): Promise<T> {
    void next.then(
      () => this.changed(),
      () => undefined,
    )
    return next
  }
  private turn<T>(
    run: (held: Held | null) => Promise<Done<T> & { opens?: Held; byRecovery?: boolean }>,
    whole = true,
  ): Promise<T> {
    if (this.session.keys && !this.relock.stands()) this.shut()
    const { session } = this
    const next = this.queue.then(async () => {
      const { opens, byRecovery, change, answer } = await inPassTurn(async (keep) => {
        const now = await this.caughtUp(session, whole)
        if (now) await keep(await replacedKept(deviceRows, now))
        return await run(now)
      })
      const from = opens ?? session.keys
      const now = from && change ? await heldWith(from, change) : from
      if (now && !session.signal.aborted) {
        this.show(session, now, opens ? byRecovery === true : this.mustChangePassword)
        if (opens) this.nowOpen()
      }
      if (change?.keyring) this.tookKeyring()
      return answer
    })
    this.queue = settled(next)
    return next
  }
  private async caughtUp(session: Session, whole: boolean): Promise<Held | null> {
    const keyring = (await readKeyring())?.keyring
    if (keyring) this.tookKeyring()
    this.superseded = await supersededOf(deviceRows)
    const held = session.keys
    if (!held) return null
    if (keyring?.pub !== held.opened.pair.pub) {
      if (session === this.session) this.shut()
      session.keys = null
      return null
    }
    const rows = whole ? await rowsOn(deviceRows) : { vaults: await deviceRows.vaults() }
    const now = session.renewed(await heldWith(held, rows))
    if (now && !session.signal.aborted) this.show(session, now, this.mustChangePassword)
    return now
  }
  private tookKeyring(): void {
    if (this.state === 'new' || (this.state === 'loading' && this.watchingAccount)) this.#door = { at: 'locked' }
  }
  private changed(): void {
    for (const run of this.listeners) run()
  }
  private held(): Held {
    const held = this.#open && this.relock.stands() ? this.session.keys : null
    if (!held) throw new Error('pass: Pass is locked')
    return held
  }
  private show(session: Session, held: Held, mustChangePassword: boolean): void {
    const vaults = [...held.vaults.values()].map((one) => one.vault)
    const items = [...held.items.values()].map((one) => one.item)
    session.keys = held
    this.#door = {
      at: 'open',
      overLimit: overLimit(held),
      vaults: inPlace(this.vaults, vaults),
      items: inPlace(this.items, items),
      mustChangePassword,
    }
  }
  private nowOpen(): void {
    this.superseded = []
    if (this.leftBehind) {
      forget(LEFT_BEHIND)
      this.leftBehind = false
    }
    this.relock.opened()
  }
  private async openedBy(keyring: Keyring, way: Unlock): Promise<Opened | null> {
    if (way.password !== undefined) return await openWithPassword(keyring, way.password)
    if (way.recovery !== undefined) return await openWithRecovery(keyring, way.recovery)
    if (way.pin === undefined && !way.device) return null
    const root = await (way.pin === undefined ? this.device.rootByDevice() : this.device.rootByPin(way.pin))
    return root && (await openedWith(keyring, root))
  }
  private changeAll(ids: string[], next: (now: Envelope) => Partial<Envelope> | null): Promise<Item[]> {
    return this.serial((held) => changes.changedItems(held, ids, next))
  }
}
export const pass = new PassStore()
useNativeStretcher()
providePort('lock.pass', () => pass.state === 'open')
const caughtUp = followed(passVersion, () => pass.catchUp())
windows.reads(
  'pass',
  whenQuiet(() => void caughtUp().catch(() => undefined), CATCH_UP, CATCH_UP_BY),
)
