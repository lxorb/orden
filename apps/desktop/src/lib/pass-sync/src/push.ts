import { mergedKeyring } from '@orden/pass/keyring'
import type { ItemRow as WireItem, KeyringRow as AccountKeyring } from '@orden/pass/wire'
import { itemRowIn, keyringRowIn, vaultRowIn } from '@orden/pass/wire'
import { refOf, type ItemRef, type ItemRow, type KeyringRow, type VaultRow } from './local'
import { mergedEnvelope } from './merge'
import { accountHolds, mergedRow } from './one-place'
import { intoOwnVault } from './own-vault'
import { mergedMeta } from './pull'
import { itemsBack } from './removed'
import { historyUnder, holdsAll, keptUnder, openedRow, tombstoneOf, versionsOf } from './rows'
import type { Landed } from './sync'
import { NO_SUCH_ITEM, NOT_YOUR_ROLE, OWNER_STAYS, ROTATED, STALE } from './sync'
import type { Exchange, SyncWorld } from './sync-world'
import {
  accountKeyringMeta,
  baseOf,
  cursorMeta,
  itemBaseMeta,
  itemBaseOf,
  keyringBaseMeta,
  keyringBaseOf,
  supersededMeta,
  vaultBaseMeta,
  vaultBaseOf,
  type VaultBase,
} from './synced'

type Sent = 'sent' | 'again' | 'stuck'
export type Pushed = Sent | 'conflict'
async function pushedKeyring(world: SyncWorld): Promise<Pushed> {
  const { rows, api } = world
  const row = await rows.keyring()
  if (!row?.pending) return 'sent'
  const answer = await api.putKeyring(row.keyring, (await keyringBaseOf(rows))?.rev ?? 0)
  if (answer.ok) return await settledKeyring(world, row, answer.value.rev)
  const theirs = keyringRowIn(answer.current)
  if (answer.error !== STALE || (!theirs && answer.current !== null)) return 'stuck'
  return await mergedKeys(world, theirs)
}
async function mergedKeys(world: SyncWorld, theirs: AccountKeyring | null): Promise<Pushed> {
  return await world.exclusive(async () => {
    if (!theirs) return { change: { meta: [keyringBaseMeta(null)] }, answer: 'again' }
    const now = await world.rows.keyring()
    if (!now) throw new Error('pass: the keyring of this device is gone')
    if (theirs.keyring.pub !== now.keyring.pub) {
      return { change: { meta: [accountKeyringMeta(theirs)] }, answer: 'conflict' }
    }
    const was = await keyringBaseOf(world.rows)
    const { keyring, lost } = mergedKeyring(was?.keyring ?? null, now.keyring, theirs.keyring)
    const meta = [keyringBaseMeta(theirs), ...(lost.length ? [supersededMeta(lost)] : [])]
    return { change: { keyring: { keyring, rev: theirs.rev + 1, pending: true }, meta }, answer: 'again' }
  })
}
async function settledKeyring(world: SyncWorld, sent: KeyringRow, rev: number): Promise<Sent> {
  return await world.exclusive(async () => {
    const meta = [keyringBaseMeta({ keyring: sent.keyring, rev }), accountKeyringMeta(null)]
    const now = await world.rows.keyring()
    const settled = now && JSON.stringify(now.keyring) === JSON.stringify(sent.keyring)
    return { change: { meta, ...(settled && { keyring: { ...now, rev, pending: false } }) }, answer: 'sent' }
  })
}
async function pushedVault(world: SyncWorld, row: VaultRow): Promise<Sent> {
  const { meta, key, keyVersion, proof = null, accepted = null } = row
  const rev = (await vaultBaseOf(world.rows, row.id))?.rev ?? 0
  const made = rev === 0 ? { key, keyVersion, proof, accepted } : {}
  const answer = await world.api.putVault(row.id, { rev, meta, ...made })
  if (answer.ok) return await settledVault(world, row, answer.value)
  if (answer.error === NOT_YOUR_ROLE) return await vaultGivenBack(world, row.id)
  if (answer.error !== STALE) return 'stuck'
  const current = vaultRowIn(answer.current)
  return current && !current.deleted ? await mergedVault(world, row, current) : 'again'
}
async function settledVault(world: SyncWorld, sent: VaultRow, { rev }: Landed): Promise<Sent> {
  return await world.exclusive(async () => {
    const meta = [vaultBaseMeta(sent.id, { rev, meta: sent.meta })]
    const now = (await world.rows.vaults()).find((one) => one.id === sent.id)
    const settled = now?.pending && !now.deleted && now.meta === sent.meta
    return { change: { meta, vaults: settled ? [{ ...now, rev, pending: false }] : [] }, answer: 'sent' }
  })
}
async function mergedVault(world: SyncWorld, sent: VaultRow, theirs: VaultBase): Promise<Sent> {
  return await world.exclusive(async (held) => {
    const box = held?.vaults.get(sent.id)
    if (!box?.row.pending || box.row.meta !== sent.meta) return { answer: 'again' }
    const base = { rev: theirs.rev, meta: theirs.meta }
    const meta = await mergedMeta(box, await vaultBaseOf(world.rows, sent.id), { key: box.key, meta: theirs.meta })
    if (meta === null) return { answer: 'again' }
    const vaults = [{ ...box.row, rev: theirs.rev + 1, meta }]
    return { change: { vaults, meta: [vaultBaseMeta(sent.id, base)] }, answer: 'again' }
  })
}
const readAgain = (world: SyncWorld) => cursorMeta({ account: world.account, seq: 0 })
async function vaultGivenBack(world: SyncWorld, id: string): Promise<Sent> {
  return await world.exclusive(async () => {
    const now = (await world.rows.vaults()).find((one) => one.id === id)
    const base = await vaultBaseOf(world.rows, id)
    if (!now?.pending || !base) return { answer: 'stuck' }
    const vault = { ...now, ...base, deleted: false, pending: false }
    const items = now.deleted ? await itemsBack(world.rows, id) : []
    return { change: { vaults: [vault], items, meta: [readAgain(world)] }, answer: 'again' }
  })
}
async function itemGivenBack(world: Exchange, sent: ItemRow, moved?: ItemRow): Promise<Sent> {
  const { rows } = world
  return await world.exclusive(async (held) => {
    const box = held?.vaults.get(sent.vault)
    const now = await rows.item(sent.vault, sent.id)
    if (!held || !box || !now?.pending) return { answer: 'stuck' }
    const base = await accountHolds(world, sent)
    const to = moved && (await rows.item(moved.vault, moved.id))
    const last = to ?? now
    const key = held.vaults.get(last.vault)?.key
    const mine = key && (await openedRow(key, last))
    if (!base) {
      if (!mine) return { answer: 'stuck' }
      const unsent = [{ row: now, envelope: mine.envelope }]
      const change = await intoOwnVault(world, held, new Set([sent.vault]), unsent)
      return { change: { ...change, meta: [itemBaseMeta(sent.vault, sent.id, null)] }, answer: 'again' }
    }
    const theirs = { ...now, ...base, deleted: false, pending: false }
    const kept = await openedRow(box.key, theirs)
    const versions = to && key && kept ? await historyUnder(rows, key, to, kept.itemKey) : []
    if (mine && !(kept && holdsAll(kept.envelope, mine.envelope))) {
      const own = { ...mine, at: last.at, refused: true as const }
      versions.push(await keptUnder(sent.id, own, kept?.itemKey ?? mine.itemKey))
    }
    return {
      change: {
        items: [theirs, ...(to ? [{ ...tombstoneOf(to, Date.now()), rev: to.rev, pending: false }] : [])],
        versions: await versionsOf(rows, box.key, sent, versions),
        dropVersions: to && kept ? [to] : [],
        meta: [readAgain(world)],
      },
      answer: 'again',
    }
  })
}
async function settledVaultGone(world: SyncWorld, sent: VaultRow): Promise<Sent> {
  return await world.exclusive(async () => {
    const inside = (await world.rows.items()).filter((one) => one.vault === sent.id)
    return {
      change: {
        vaults: [{ ...sent, pending: false }],
        items: inside.filter((one) => one.pending).map((one) => ({ ...one, pending: false })),
        meta: [vaultBaseMeta(sent.id, null), ...inside.map((one) => itemBaseMeta(one.vault, one.id, null))],
      },
      answer: 'sent',
    }
  })
}
async function pushedVaultGone(world: SyncWorld, row: VaultRow): Promise<Sent> {
  const base = await vaultBaseOf(world.rows, row.id)
  if (base) {
    const answer =
      row.role === 'owner' ? await world.api.deleteVault(row.id) : await world.api.leaveVault(row.id, world.email)
    if (!answer.ok && (answer.error === NOT_YOUR_ROLE || answer.error === OWNER_STAYS)) {
      return await vaultGivenBack(world, row.id)
    }
    if (!answer.ok && answer.status !== 404) return 'stuck'
  }
  return await settledVaultGone(world, row)
}
async function settledItem(world: SyncWorld, sent: ItemRow, landed: Landed): Promise<Sent> {
  return await world.exclusive(async () => {
    const meta = [itemBaseMeta(sent.vault, sent.id, { ...baseOf(sent), rev: landed.rev })]
    const now = await world.rows.item(sent.vault, sent.id)
    const settled = now?.pending && now.body === sent.body
    const items = settled ? [{ ...now, rev: landed.rev, at: landed.at, pending: false }] : []
    return { change: { meta, items }, answer: 'sent' }
  })
}
async function settledTombstone(world: SyncWorld, sent: ItemRow, rev: number | null): Promise<Sent> {
  return await world.exclusive(async () => {
    const meta = [itemBaseMeta(sent.vault, sent.id, null)]
    const now = await world.rows.item(sent.vault, sent.id)
    const items = now?.pending && now.deleted ? [{ ...now, rev: rev ?? now.rev, pending: false }] : []
    return { change: { meta, items }, answer: 'sent' }
  })
}
async function mergedItem(world: Exchange, sent: ItemRow, theirs: WireItem, at: ItemRef): Promise<Sent> {
  const { rows } = world
  return await world.exclusive(async (held) => {
    const box = held?.vaults.get(sent.vault)
    const from = held?.vaults.get(at.vault)
    const now = await rows.item(sent.vault, sent.id)
    if (!box || !from || !now?.pending || now.body !== sent.body) return { answer: 'again' }
    const current = { ...theirs, vault: at.vault, id: at.id }
    const ours = await openedRow(box.key, now)
    const yours = await openedRow(from.key, current)
    if (!ours || !yours) return { answer: 'again' }
    const base = await itemBaseOf(rows, at.vault, at.id)
    const was = base ? await openedRow(from.key, { ...current, ...base }) : null
    const isMoved = at.vault !== sent.vault
    const there = isMoved ? { ...yours.envelope, folder: ours.envelope.folder } : yours.envelope
    const { envelope, lost } = mergedEnvelope(was?.envelope ?? null, ours.envelope, there)
    const mine = { ...ours, at: now.at, body: now.body }
    const other = { ...yours, at: current.at, body: current.body }
    const rev = (isMoved ? now.rev : current.rev) + 1
    const row = await mergedRow(box, sent.id, rev, envelope, isMoved ? [mine, other] : [other, mine])
    const versions = await versionsOf(rows, box.key, sent, lost ? [lost === 'mine' ? mine : other] : [])
    const meta = [itemBaseMeta(at.vault, at.id, baseOf(current))]
    return { change: { items: [row], versions, meta }, answer: 'again' }
  })
}
async function trashedOf(world: SyncWorld, row: ItemRow): Promise<boolean | undefined> {
  return await world.exclusive(async (held) => {
    const box = held?.vaults.get(row.vault)
    const opened = box ? await openedRow(box.key, row) : null
    return { answer: opened ? opened.envelope.trashed !== null : undefined }
  })
}
async function pushedItem(world: Exchange, row: ItemRow): Promise<Sent> {
  const { key, body, keyVersion } = row
  const ref = refOf(row)
  const rev = world.gone.get(ref) ?? (await itemBaseOf(world.rows, row.vault, row.id))?.rev ?? 0
  const trashed = await trashedOf(world, row)
  const sent = { rev, key, body, keyVersion, ...(trashed === undefined ? {} : { trashed }) }
  const answer = await world.api.putItem(row.vault, row.id, sent)
  if (answer.ok) {
    world.gone.delete(ref)
    return await settledItem(world, row, answer.value)
  }
  if (answer.error === NOT_YOUR_ROLE) return await itemGivenBack(world, row)
  if (answer.error === ROTATED) return 'again'
  return await metItem(world, row, row, answer)
}
async function metItem(
  world: Exchange,
  sent: ItemRow,
  at: ItemRef,
  { error, current: said }: { error: string; current: unknown },
): Promise<Sent> {
  const current = error === STALE ? itemRowIn(said) : null
  if (!current) return 'stuck'
  if (!current.deleted) {
    world.gone.delete(refOf(at))
    return await mergedItem(world, sent, current, at)
  }
  world.gone.set(refOf(at), current.rev)
  return 'again'
}
async function revived(world: SyncWorld, sent: ItemRow, current: WireItem): Promise<Sent> {
  return await world.exclusive(async () => {
    const now = await world.rows.item(sent.vault, sent.id)
    if (!now?.pending || !now.deleted) return { answer: 'sent' }
    const meta = [itemBaseMeta(sent.vault, sent.id, baseOf(current))]
    return { change: { items: [{ ...current, pending: false }], meta }, answer: 'sent' }
  })
}
async function pushedTombstone(world: Exchange, row: ItemRow): Promise<Sent> {
  const base = await accountHolds(world, row)
  if (!base) return await settledTombstone(world, row, null)
  const answer = await world.api.deleteItem(row.vault, row.id, base.rev)
  if (answer.ok) return await settledTombstone(world, row, answer.value.rev)
  if (answer.error === NOT_YOUR_ROLE) return await itemGivenBack(world, row)
  if (answer.error === NO_SUCH_ITEM) return await settledTombstone(world, row, null)
  if (answer.error !== STALE) return 'stuck'
  const current = itemRowIn(answer.current)
  if (!current || current.deleted) return await settledTombstone(world, row, current?.rev ?? null)
  return await revived(world, row, current)
}
async function pushedMove(world: Exchange, from: ItemRow, rev: number, to: ItemRow): Promise<Sent> {
  const { key, body, keyVersion } = to
  const answer = await world.api.moveItem(from.vault, from.id, { to: to.vault, rev, key, body, keyVersion })
  if (answer.ok) {
    await settledTombstone(world, from, rev + 1)
    return await settledItem(world, to, answer.value)
  }
  if (answer.error === ROTATED) return 'again'
  if (answer.error === NOT_YOUR_ROLE) return await itemGivenBack(world, from, to)
  const met = await metItem(world, to, from, answer)
  if (met !== 'stuck') return met
  const made = await pushedItem(world, to)
  return made === 'sent' ? await pushedTombstone(world, from) : made
}
function both(a: Sent, b: Sent): Sent {
  if (a === 'again' || b === 'again') return 'again'
  return a === 'stuck' || b === 'stuck' ? 'stuck' : 'sent'
}
async function pushedItems(world: Exchange, gone: ReadonlySet<string>): Promise<Sent> {
  const all = (await world.rows.items()).filter((one) => !gone.has(one.vault))
  const places = new Map<string, number>()
  for (const { id, deleted } of all) if (!deleted) places.set(id, (places.get(id) ?? 0) + 1)
  const waiting = all.filter((one) => one.pending)
  const held = new Map<ItemRow, number>()
  for (const row of waiting) {
    const base = await accountHolds(world, row)
    if (base) held.set(row, base.rev)
  }
  const left = new Map(waiting.filter((one) => one.deleted && held.has(one)).map((one) => [one.id, one]))
  const moved = new Set<ItemRow>()
  const puts: ItemRow[] = []
  let sent: Sent = 'sent'
  for (const row of waiting.filter((one) => !one.deleted)) {
    const from = held.has(row) ? undefined : left.get(row.id)
    const rev = from && !moved.has(from) && held.get(from)
    if (from && rev) {
      moved.add(from)
      sent = both(sent, await pushedMove(world, from, rev, row))
    } else if (held.has(row) || places.get(row.id) === 1) puts.push(row)
    else sent = both(sent, 'stuck')
  }
  for (const row of waiting) if (row.deleted && !moved.has(row)) sent = both(sent, await pushedTombstone(world, row))
  for (const row of puts) sent = both(sent, await pushedItem(world, row))
  return sent
}
export async function pushed(world: Exchange): Promise<Pushed> {
  const keyring = await pushedKeyring(world)
  if (keyring !== 'sent') return keyring
  const vaults = (await world.rows.vaults()).filter((one) => one.pending)
  let all: Sent = 'sent'
  for (const row of vaults) {
    all = both(all, row.deleted ? await pushedVaultGone(world, row) : await pushedVault(world, row))
  }
  const gone = new Set(vaults.filter((one) => one.deleted).map((one) => one.id))
  all = both(all, await pushedItems(world, gone))
  if (world.files) all = both(all, await (await import('./file-sync')).pushedFiles(world))
  return all
}
