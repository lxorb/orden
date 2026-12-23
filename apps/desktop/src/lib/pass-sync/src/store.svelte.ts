import { base64, randomBytes, unbase64 } from '@orden/pass/bytes'
import { openText, seal, WrongSecret } from '@orden/pass/crypto'
import { openForDevice, pinIn, sealForDevice } from '@orden/pass/device'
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
import type { Content, Envelope, Folder, Item, Vault, VaultMeta } from '@orden/pass/types'
import type { Invite, Member, MemberState } from '@orden/pass/wire'
import { rank } from '@orden/pass/urls'
import { untrack } from 'svelte'
import { account } from '../../accounts/src/api'
import { message } from '../../ui-kit/src/api'
import { deviceCan, deviceSays, Relock } from '../../protect/src/api'
import { passOn } from '../../gates/src/api'
import { forget, Kept, secrets, storedText, whenQuiet } from '../../platform/src/api'
import { adoptedChange } from './adopt'
import type { AliasAccount } from './alias-account'
import type { Picked } from './attachments'
import { copySecret } from './clipboard'
import type { FileApi } from './file-api'
import { deviceRows } from './device-rows'
import { forgottenAttachment, forgottenItemFiles, refusedUploads, unsentFiles } from './file-queue'
import type { Change, DeviceRow, Done, KeyringRow, Meta, VaultRow } from './local'
import {
  clearPinTries,
  inPassTurn,
  KEPT_AFTER_DELETE,
  onWrittenElsewhere,
  readDevice,
  readItems,
  readKeyring,
  readMeta,
  spendPinTry,
  writeDevice,
} from './local'
import { ownVaults } from './own-vaults'
import type { Held, HeldItem, Put } from './rows'
import {
  editableItems,
  envelopeOf,
  heldItem,
  heldVault,
  heldWith,
  importedPuts,
  metaOf,
  newId,
  nothingHeld,
  openedAll,
  openVersions,
  replacedKept,
  rowsOn,
  sealPuts,
  tombstoneOf,
  unlockedAll,
} from './rows'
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
  memberPerson,
  personFor,
  removedMember,
  roleGiven,
  type Sharing,
  trustBackfilled,
} from './share'
import type { Signed } from './share-call'
import { mayEdit, mayManage, vaultForNew } from './share-rules'
import { accountKeyringOf, changedKeyring, supersededMeta, supersededOf } from './synced'
import { trustWords, type TrustProblem } from './trust-problem'
import { changedVaultRow, newVaultRow } from './vault-made'
import { useNativeStretcher } from './stretcher'

export type { LockWay, PassSettings } from './settings'
export type PassState = 'loading' | 'new' | 'locked' | 'open'
export interface Unlock {
  password?: string
  pin?: string
  device?: true
  recovery?: string
}
export const PIN_TRIES = 5
const DEVICE_SECRET = 'pass-device'
const LEFT_BEHIND = 'orden:pass-left-behind'
const HIBP = 'hibp'
const ALIAS = 'alias'
const SEALED_HERE = [HIBP, ALIAS]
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
  held: Held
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
type Keychain = Awaited<ReturnType<typeof secrets>>
let keychain: Keychain | null = null
function withKeychain<T>(use: (one: Keychain) => Promise<T>): Promise<T> {
  return keychain ? use(keychain) : secrets().then((one) => use((keychain = one)))
}
async function deviceSecret(): Promise<Uint8Array<ArrayBuffer> | null> {
  const text = await withKeychain((one) => one.readSecret(DEVICE_SECRET))
  if (text === null) return null
  try {
    const bytes = unbase64(text)
    return bytes.length === 32 ? bytes : null
  } catch {
    return null
  }
}
async function ensuredDeviceSecret(): Promise<Uint8Array<ArrayBuffer>> {
  const known = await deviceSecret()
  if (known) return known
  const made = randomBytes(32)
  await withKeychain((one) => one.writeSecret(DEVICE_SECRET, base64(made)))
  return made
}
async function keyringNow(): Promise<KeyringRow> {
  const row = await readKeyring()
  if (!row) throw new Error('pass: Pass is not set up on this device')
  return row
}
async function movedSealed(from: Opened, to: Opened): Promise<Meta[]> {
  const moved: Meta[] = []
  for (const name of SEALED_HERE) {
    const sealed = await readMeta(name)
    if (typeof sealed !== 'string') continue
    const text = await openText(from.root, sealed, 'local', name).catch(() => null)
    moved.push([name, text === null ? null : await seal(to.root, text, 'local', name)])
  }
  return moved
}
async function puttingOne(held: Held, put: Put): Promise<{ change: Change; answer: Item }> {
  const { change, made } = await sealPuts(deviceRows, held, [put])
  const [answer] = made
  if (!answer) throw new Error('pass: the item was not written')
  return { change, answer }
}
async function removing(gone: readonly HeldItem[]): Promise<Change> {
  const at = Date.now()
  const rows = gone.map((one) => one.row)
  const files = await forgottenItemFiles(
    deviceRows,
    rows.map((row) => row.id),
  )
  return { items: rows.map((row) => tombstoneOf(row, at)), dropVersions: rows, ...files }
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
  readonly mustChangePassword = $derived(this.#open?.mustChangePassword ?? false)
  private readonly kept = new Kept(SETTINGS_KEY, settingsIn)
  pinTries = $state(PIN_TRIES)
  superseded = $state.raw<readonly Way[]>([])
  leftBehind = $state(storedText(LEFT_BEHIND) === '1')
  canDevice = $state(false)
  canPin = $state(false)
  error = $state<string | null>(null)
  conflict = $state(false)
  trustProblem = $state<string | null>(null)
  fileSource: () => Promise<FileApi | null> = async () => (await files()).accountFiles()
  synced: () => Promise<void> = () => Promise.resolve()
  aliasesStopped: Promise<void> = Promise.resolve()
  private heardFor = $state<string | null>(null)
  private watchingAccount = false
  private queue: Promise<unknown> = Promise.resolve()
  private unlocking: Promise<unknown> = Promise.resolve()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- who is listening; nothing renders from it
  private readonly listeners = new Set<() => void>()
  private session = new AbortController()
  private readonly relock = new Relock(
    'orden:pass-lock',
    () => this.settings.relockAfter,
    () => this.shut(),
  )
  get settings(): PassSettings {
    return this.kept.value
  }
  async start(): Promise<void> {
    const [keyring, device] = await Promise.all([readKeyring(), readDevice()])
    this.canPin = await withKeychain((one) => Promise.resolve(one.secretsGuarded()))
    this.canDevice = this.canPin && (await deviceCan())
    this.sawDevice(device)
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
  get opened(): AbortSignal {
    return this.session.signal
  }
  lock(): void {
    this.relock.lock()
  }
  private shut(): void {
    this.session.abort()
    this.session = new AbortController()
    if (this.#open) this.#door = { at: 'locked' }
  }
  async useLock(way: LockWay, pin?: string): Promise<boolean> {
    const { opened } = this.held()
    if (way === 'password') {
      await this.forgetDevice()
      return true
    }
    if (way === 'pin' ? !this.canPin : !this.canDevice) return false
    if (way === 'pin' && (pin === undefined || pinIn(pin) === null)) return false
    if (way === 'device' && !(await deviceSays('Unlock Pass'))) return false
    try {
      const secret = await ensuredDeviceSecret()
      const seal = await sealForDevice(opened.root, secret, way === 'pin' ? pin : undefined, pinKdf)
      await this.keepDevice({ seal, kdf: pinKdf })
      return true
    } catch (error) {
      this.error = message(error, 'This device could not keep the key.')
      return false
    }
  }
  async changePassword(old: string, password: string): Promise<boolean> {
    if (password === '') return false
    const done = await this.serial(async ({ opened }) => {
      if (!this.mustChangePassword && !(await this.confirmPassword(old))) return { answer: false }
      const now = await keyringNow()
      return { change: changedKeyring(now, await changePassword(now.keyring, opened, password, kdf)), answer: true }
    })
    if (done && this.#open) this.#door = { ...this.#open, mustChangePassword: false }
    return done
  }
  async newRecovery(password: string): Promise<string | null> {
    return await this.serial(async ({ opened }) => {
      if (!(await this.confirmPassword(password))) return { answer: null }
      const now = await keyringNow()
      const made = await newRecovery(now.keyring, opened)
      return { change: changedKeyring(now, made.keyring), answer: made.recovery }
    })
  }
  async confirmPassword(password: string): Promise<boolean> {
    const row = await readKeyring()
    return row !== null && (await this.openedByPassword(row.keyring, password)) !== null
  }
  async hibpKey(): Promise<string> {
    const { opened } = this.held()
    const sealed = await readMeta(HIBP)
    if (typeof sealed !== 'string') return ''
    try {
      return await openText(opened.root, sealed, 'local', HIBP)
    } catch {
      return ''
    }
  }
  async setHibpKey(key: string): Promise<void> {
    await this.keepSealed(HIBP, key.trim())
  }
  async aliasProvider(): Promise<AliasAccount | null> {
    const { opened } = this.held()
    const sealed = await readMeta(ALIAS)
    if (typeof sealed !== 'string') return null
    try {
      const text = await openText(opened.root, sealed, 'local', ALIAS)
      return (await import('./alias-account')).aliasAccountIn(text)
    } catch {
      return null
    }
  }
  async setAliasProvider(account: AliasAccount | null): Promise<void> {
    const key = account?.key.trim() ?? ''
    await this.keepSealed(ALIAS, account && key !== '' ? JSON.stringify({ ...account, key }) : '')
  }
  private keepSealed(name: string, text: string): Promise<void> {
    return this.serial(async ({ opened }) => ({
      change: { meta: [[name, text === '' ? null : await seal(opened.root, text, 'local', name)]] },
      answer: undefined,
    }))
  }
  attach(id: string, picked: Picked): Promise<Item> {
    return this.serial(async (held) => {
      const { key, item } = heldItem(held, id)
      const { attachment, files: parts, waiting } = await (await files()).sealedAttachment(deviceRows, key, id, picked)
      const attachments = [...item.attachments, attachment]
      const envelope = { ...envelopeOf(item), attachments, modified: Date.now() }
      const { change, answer } = await puttingOne(held, { vault: item.vault, id, envelope })
      return { change: { ...change, files: parts, meta: [waiting] }, answer }
    })
  }
  detach(id: string, file: string): Promise<Item> {
    return this.serial(async (held) => {
      const { item } = heldItem(held, id)
      const attachments = item.attachments.filter((one) => one.id !== file)
      const envelope = { ...envelopeOf(item), attachments, modified: Date.now() }
      const { change, answer } = await puttingOne(held, { vault: item.vault, id, envelope })
      return { change: { ...change, ...(await forgottenAttachment(deviceRows, item.vault, id, file)) }, answer }
    })
  }
  async fileBytes(id: string, file: string): Promise<Uint8Array<ArrayBuffer>> {
    const { key, item } = heldItem(this.held(), id)
    const attachment = item.attachments.find((one) => one.id === file)
    if (!attachment) throw new Error('pass: no such file')
    return await (await files()).openedAttachment(key, item, attachment, this.fileSource)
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
    return this.serial(async (held) => {
      const box = heldVault(held, id, mayManage)
      return { change: { vaults: [await changedVaultRow(box, make(box.vault))] }, answer: undefined }
    })
  }
  async deleteVault(id: string): Promise<void> {
    await this.serial(async (held) => {
      const { row } = heldVault(held, id)
      if (held.vaults.size <= 1) throw new Error('pass: the last vault cannot be deleted')
      const inside = [...held.items.values()].filter((one) => one.row.vault === id)
      const change = await removing(inside)
      return {
        change: { ...change, vaults: [{ ...row, rev: row.rev + 1, pending: true, deleted: true }] },
        answer: undefined,
      }
    })
    if (this.settings.defaultVault === id) this.setSetting('defaultVault', null)
  }
  moveAll(from: string, to: string): Promise<void> {
    return this.moveThose((item) => item.vault === from, to, null)
  }
  vaultForNew(wanted: string | null = null): string {
    return vaultForNew(this.vaults, wanted, this.settings.defaultVault)
  }
  create(vault: string, content: Content, folder: string | null = null): Promise<Item> {
    return this.serial((held) => {
      const envelope = { ...newEnvelope(content, Date.now()), folder }
      return puttingOne(held, { vault, id: newId(), envelope, fresh: true })
    })
  }
  update(id: string, make: (now: Content) => Content): Promise<Item> {
    return this.serial(async (held) => {
      const { item } = heldItem(held, id)
      const envelope = { ...envelopeOf(item), content: make(item.content), modified: Date.now() }
      return await puttingOne(held, { vault: item.vault, id, envelope })
    })
  }
  duplicate(id: string): Promise<Item> {
    const { item } = heldItem(this.held(), id)
    const content = { ...item.content, title: `Copy of ${item.content.title}` }
    const vault = this.vaultForNew(item.vault)
    return this.create(vault, content, vault === item.vault ? item.folder : null)
  }
  async trash(ids: string[]): Promise<void> {
    const at = Date.now()
    const trashed = await this.changeAll(ids, (envelope) =>
      envelope.trashed === null ? { ...envelope, trashed: at } : null,
    )
    this.aliasesStopped = import('./alias-make')
      .then(({ stoppedAliases }) => stoppedAliases(this, trashed))
      .catch(() => undefined)
  }
  async restore(ids: string[]): Promise<void> {
    await this.changeAll(ids, (envelope) => (envelope.trashed === null ? null : { ...envelope, trashed: null }))
  }
  remove(ids: string[]): Promise<void> {
    return this.removeThose((item) => ids.includes(item.id))
  }
  emptyTrash(): Promise<void> {
    return this.removeThose((item) => item.trashed !== null)
  }
  private removeThose(which: (item: Item) => boolean): Promise<void> {
    return this.serial(async (held) => {
      const gone = editableItems(held).filter((one) => which(one.item))
      return { change: await removing(gone), answer: undefined }
    })
  }
  move(ids: string[], vault: string, folder: string | null = null): Promise<void> {
    return this.moveThose((item) => ids.includes(item.id), vault, folder)
  }
  private moveThose(which: (item: Item) => boolean, vault: string, folder: string | null): Promise<void> {
    return this.serial(async (held) => {
      heldVault(held, vault, mayEdit)
      const puts = editableItems(held).flatMap(({ item }) => {
        if (!which(item) || (item.vault === vault && item.folder === folder)) return []
        return [{ vault, id: item.id, envelope: { ...envelopeOf(item), folder } }]
      })
      const { change } = await sealPuts(deviceRows, held, puts)
      return { change, answer: undefined }
    })
  }
  async pin(id: string, on: boolean): Promise<void> {
    await this.changeAll([id], (envelope) => (envelope.pinned === on ? null : { ...envelope, pinned: on }))
  }
  async monitor(id: string, on: boolean): Promise<void> {
    await this.changeAll([id], (envelope) => (envelope.monitored === on ? null : { ...envelope, monitored: on }))
  }
  async used(id: string): Promise<void> {
    const at = Date.now()
    await this.changeAll([id], (envelope) => ({ ...envelope, used: at }))
  }
  async history(id: string): Promise<Item[]> {
    const held = this.held()
    return await openVersions(deviceRows, heldVault(held, heldItem(held, id).item.vault), id)
  }
  restoreVersion(id: string, rev: number): Promise<Item> {
    return this.serial(async (held) => {
      const { item } = heldItem(held, id)
      const version = (await this.history(id)).find((one) => one.rev === rev)
      if (!version) throw new Error('pass: no such version')
      const unsent = await unsentFiles(deviceRows, id)
      const back = version.attachments.filter(
        (one) => unsent.has(one.id) && !item.attachments.some((other) => other.id === one.id),
      )
      const attachments = [...item.attachments, ...back]
      const envelope = { ...envelopeOf(item), content: version.content, attachments, modified: Date.now() }
      return await puttingOne(held, { vault: item.vault, id, envelope })
    })
  }
  clearHistory(id: string): Promise<void> {
    return this.serial((held) =>
      Promise.resolve({ change: { dropVersions: [heldItem(held, id).row] }, answer: undefined }),
    )
  }
  setSetting<K extends keyof PassSettings>(key: K, value: PassSettings[K]): void {
    this.kept.change((now) => ({ ...now, [key]: value }))
  }
  async copy(text: string): Promise<void> {
    await copySecret(text, this.settings.clipboardClear)
  }
  importItems(imported: Imported, into: string): Promise<{ added: number }> {
    return this.serial(async (held) => {
      const now = Date.now()
      const given = imported.vaults.filter((one) => one.items.length)
      const vaults: VaultRow[] = []
      const puts: Put[] = []
      if (into === 'new') {
        for (const one of given) {
          const id = newId()
          const folders: Folder[] = []
          puts.push(...importedPuts(id, folders, one, now))
          vaults.push(await newVaultRow(held.opened, { name: one.name, folders }, id))
        }
      } else {
        const box = heldVault(held, into, mayManage)
        const folders = [...box.vault.folders]
        puts.push(...given.flatMap((one) => importedPuts(into, folders, one, now)))
        if (folders.length !== box.vault.folders.length) vaults.push(await changedVaultRow(box, { folders }))
      }
      const { change } = await sealPuts(deviceRows, await heldWith(held, { vaults }), puts)
      return { change: { ...change, vaults }, answer: { added: puts.length } }
    })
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
    const json = exportJson(own.map(({ vault, items }) => ({ meta: metaOf(vault), items: items.map(envelopeOf) })))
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
  async invite(vault: string, person: Person, role: InvitedRole): Promise<MemberState> {
    const state = await invitedState(await this.sharing(), vault, person, role)
    await this.synced()
    return state
  }
  async confirmMember(vault: string, person: Person): Promise<void> {
    await confirmedMember(await this.sharing(), vault, person)
    await this.synced()
  }
  async setRole(vault: string, email: string, role: InvitedRole): Promise<void> {
    await roleGiven(await this.sharing(), vault, email, role)
    await this.synced()
  }
  async removeMember(vault: string, email: string): Promise<void> {
    await removedMember(await this.sharing(), vault, email)
    await this.synced()
  }
  async leave(vault: string): Promise<void> {
    if (this.vaults.find((one) => one.id === vault)?.role === 'owner') {
      throw new Error('pass: the owner hands the vault on before leaving it')
    }
    const { api, email } = await signed()
    await api.removeMember(vault, email)
    await this.synced()
  }
  async transfer(vault: string, email: string): Promise<void> {
    await handedOn(await this.sharing(), vault, email)
    await this.synced()
  }
  async acceptInvite(invite: Invite): Promise<void> {
    await acceptedInvite(await this.sharing(), invite)
    await this.synced()
  }
  async declineInvite(vault: string): Promise<void> {
    await (await signed()).api.decline(vault)
    await this.synced()
  }
  async inviterCode(invite: Invite): Promise<string | null> {
    return invite.fromKey ? await codeOf(invite.fromKey) : null
  }
  async deletedElsewhere(): Promise<Item[]> {
    const held = this.held()
    const after = Date.now() - KEPT_AFTER_DELETE
    const found: Item[] = []
    for (const row of await readItems()) {
      const box = held.vaults.get(row.vault)
      if (!box || !row.deleted || row.pending || row.at < after) continue
      const [last] = await openVersions(deviceRows, box, row.id)
      if (last) found.push(last)
    }
    return found
  }
  restoreDeleted(item: Item): Promise<Item> {
    return this.serial(async (held) => {
      const envelope = { ...envelopeOf(item), attachments: [], trashed: null, modified: Date.now() }
      const vault = this.vaultForNew(item.vault)
      const { change, answer } = await puttingOne(held, { vault, id: newId(), envelope, fresh: true })
      return { change: { ...change, dropVersions: [{ vault: item.vault, id: item.id }] }, answer }
    })
  }
  async inviteMeta(invite: Invite): Promise<VaultMeta | null> {
    return await invitedMeta(this.held(), invite)
  }
  onLocalChange(run: () => void): () => void {
    this.listeners.add(run)
    return () => this.listeners.delete(run)
  }
  exclusive<T>(run: (held: Held | null) => Promise<Done<T>>): Promise<T> {
    return this.turn(run, false)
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
        const meta = [...(change.meta ?? []), ...(await movedSealed(held.opened, opened))]
        return { change: { ...change, meta }, opens: nothingHeld(opened), answer: true }
      }),
    )
    if (!done) return false
    this.conflict = false
    await this.forgetDevice()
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
        if (!this.stillHolds(held)) throw new Error('pass: Pass was locked')
        return done
      }),
    )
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
    const next = this.queue.then(async () => {
      const session = this.opened
      const { held, opens, byRecovery, change, answer } = await inPassTurn(async (keep) => {
        const now = await this.caughtUp(whole)
        if (now) await keep(await replacedKept(deviceRows, now))
        return { held: now, ...(await run(now)) }
      })
      const from = opens ?? held
      const now = from && change ? await heldWith(from, change) : from
      if (now && !session.aborted) {
        this.show(now, opens ? byRecovery === true : this.mustChangePassword)
        if (opens) this.nowOpen()
      }
      if (change?.keyring) this.tookKeyring()
      return answer
    })
    this.queue = next.catch(() => undefined)
    return next
  }
  private async caughtUp(whole: boolean): Promise<Held | null> {
    const keyring = (await readKeyring())?.keyring
    if (keyring) this.tookKeyring()
    this.superseded = await supersededOf(deviceRows)
    const held = this.#open?.held
    if (!held) return null
    if (keyring?.pub !== held.opened.pair.pub) {
      this.shut()
      return null
    }
    const now = await heldWith(held, whole ? await rowsOn(deviceRows) : { vaults: await deviceRows.vaults() })
    if (!this.stillHolds(held)) return null
    this.show(now, this.mustChangePassword)
    return now
  }
  private tookKeyring(): void {
    if (this.state === 'new' || (this.state === 'loading' && this.watchingAccount)) this.#door = { at: 'locked' }
  }
  private changed(): void {
    for (const run of this.listeners) run()
  }
  private held(): Held {
    if (!this.#open) throw new Error('pass: Pass is locked')
    return this.#open.held
  }
  private stillHolds(held: Held): boolean {
    return this.#open?.held === held
  }
  private show(held: Held, mustChangePassword: boolean): void {
    const vaults = [...held.vaults.values()].map((one) => one.vault)
    const items = [...held.items.values()].map((one) => one.item)
    this.#door = {
      at: 'open',
      held,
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
    if (way.pin !== undefined) return await this.openedByPin(keyring, way.pin)
    if (way.device) return await this.openedByDevice(keyring)
    return null
  }
  private openedByPin(keyring: Keyring, pin: string): Promise<Opened | null> {
    const next = this.unlocking.then(() => this.openedByOnePin(keyring, pin))
    this.unlocking = next.catch(() => undefined)
    return next
  }
  private async openedByOnePin(keyring: Keyring, pin: string): Promise<Opened | null> {
    if ((await readDevice())?.seal.way !== 'pin') return null
    const secret = await deviceSecret()
    if (!secret) return null
    const device = await spendPinTry()
    this.sawDevice(device)
    if (device?.seal.way !== 'pin') return null
    if (device.seal.tries > PIN_TRIES) {
      await this.forgetPin()
      return null
    }
    let root: Uint8Array<ArrayBuffer>
    try {
      root = await openForDevice(device.seal, secret, pin, device.kdf)
    } catch (error) {
      if (!(error instanceof WrongSecret)) throw error
      if (device.seal.tries >= PIN_TRIES) await this.forgetPin()
      return null
    }
    this.sawDevice(await clearPinTries(device.seal.sealed))
    return await openedWith(keyring, root)
  }
  private async openedByDevice(keyring: Keyring): Promise<Opened | null> {
    const device = await readDevice()
    if (device?.seal.way !== 'device') return null
    if (!(await deviceSays('Unlock Pass'))) return null
    const secret = await deviceSecret()
    if (!secret) return null
    return await openedWith(keyring, await openForDevice(device.seal, secret, undefined, device.kdf))
  }
  private async forgetPin(): Promise<void> {
    await this.forgetDevice()
    this.pinTries = 0
  }
  private async forgetDevice(): Promise<void> {
    await this.keepDevice(null)
    if (this.canPin) await withKeychain((one) => one.forgetSecret(DEVICE_SECRET)).catch(() => undefined)
  }
  private async keepDevice(row: DeviceRow | null): Promise<void> {
    await writeDevice(row)
    this.sawDevice(row)
  }
  private sawDevice(row: DeviceRow | null): void {
    const way = row?.seal.way ?? 'password'
    if (this.settings.lock !== way) this.setSetting('lock', way)
    this.pinTries = PIN_TRIES - (row?.seal.way === 'pin' ? Math.min(row.seal.tries, PIN_TRIES) : 0)
  }
  private changeAll(ids: string[], next: (envelope: Envelope) => Envelope | null): Promise<Item[]> {
    return this.serial(async (held) => {
      const puts = editableItems(held).flatMap(({ item }) => {
        const envelope = ids.includes(item.id) ? next(envelopeOf(item)) : null
        return envelope ? [{ vault: item.vault, id: item.id, envelope }] : []
      })
      const { change, made } = await sealPuts(deviceRows, held, puts)
      return { change, answer: made }
    })
  }
}
export const pass = new PassStore()
useNativeStretcher()
onWrittenElsewhere(whenQuiet(() => void pass.catchUp().catch(() => undefined), CATCH_UP, CATCH_UP_BY))
