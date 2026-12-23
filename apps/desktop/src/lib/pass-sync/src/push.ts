import { mergedKeyring } from '@orden/pass/keyring'
import { sealedRevOf, sealItem } from '@orden/pass/keys'
import type { Envelope } from '@orden/pass/types'
import type { ItemRow as WireItem, KeyringRow as AccountKeyring } from '@orden/pass/wire'
import type { Change, ItemRow, KeyringRow, VaultRow } from './local'
import { attachmentsUnder } from './item-keys'
import { mergedEnvelope } from './merge'
import { mergedMeta } from './pull'
import { itemsBack } from './removed'
import type { Held, HeldVault } from './rows'
import { heldWith, historyUnder, keptUnder, openedRow, pendingRow } from './rows'
import { sameContent, sealPuts, tombstoneOf, versionsOf } from './rows'
import type { Answer, Landed } from './sync'
import { currentItem, currentKeyring, currentVault } from './sync'
import { NO_SUCH_ITEM, NOT_YOUR_ROLE, OWNER_STAYS, ROTATED, STALE } from './sync'
import type { SyncWorld } from './sync-world'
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
  type DeviceRows,
} from './synced'
import { newVaultRow } from './vault-made'

export type Pushed = 'pushed' | 'again' | 'conflict' | 'stuck'
const TRIES = 3
type Sent = 'sent' | 'again' | 'stuck'
async function pushedKeyring(world: SyncWorld): Promise<Pushed> {
  const { rows, api } = world
  let row = await rows.keyring()
  if (!row?.pending) return 'pushed'
  let rev = (await keyringBaseOf(rows))?.rev ?? 0
  for (let tries = 0; tries < TRIES; tries++) {
    const answer = await api.putKeyring(row.keyring, rev)
    if (answer.ok) {
      await settledKeyring(world, row, answer.value.rev)
      return 'pushed'
    }
    if (answer.error !== STALE) return 'stuck'
    const current = currentKeyring(answer)
    if (!current) {
      rev = 0
      continue
    }
    if (current.keyring.pub !== row.keyring.pub) {
      await world.exclusive(() =>
        Promise.resolve({ change: { meta: [accountKeyringMeta(current)] }, answer: undefined }),
      )
      return 'conflict'
    }
    row = await mergedRow(world, current)
    rev = current.rev
  }
  return 'stuck'
}
async function mergedRow(world: SyncWorld, theirs: AccountKeyring): Promise<KeyringRow> {
  return await world.exclusive(async () => {
    const now = await world.rows.keyring()
    if (!now) throw new Error('pass: the keyring of this device is gone')
    const was = await keyringBaseOf(world.rows)
    const { keyring, lost } = mergedKeyring(was?.keyring ?? null, now.keyring, theirs.keyring)
    const row = { keyring, rev: theirs.rev + 1, pending: true }
    const meta = [keyringBaseMeta(theirs), ...(lost.length ? [supersededMeta(lost)] : [])]
    return { change: { keyring: row, meta }, answer: row }
  })
}
async function settledKeyring(world: SyncWorld, sent: KeyringRow, rev: number): Promise<void> {
  await world.exclusive(async () => {
    const meta = [keyringBaseMeta({ keyring: sent.keyring, rev }), accountKeyringMeta(null)]
    const now = await world.rows.keyring()
    const settled = now && JSON.stringify(now.keyring) === JSON.stringify(sent.keyring)
    return { change: { meta, ...(settled && { keyring: { ...now, rev, pending: false } }) }, answer: undefined }
  })
}
async function settledVault(world: SyncWorld, sent: VaultRow, landed: Landed): Promise<'sent'> {
  return await world.exclusive(async () => {
    const meta = [vaultBaseMeta(sent.id, { rev: landed.rev, meta: sent.meta })]
    const now = (await world.rows.vaults()).find((one) => one.id === sent.id)
    const settled = now?.pending && !now.deleted && now.meta === sent.meta
    return { change: { meta, vaults: settled ? [{ ...now, rev: landed.rev, pending: false }] : [] }, answer: 'sent' }
  })
}
async function mergedVault(
  world: SyncWorld,
  sent: VaultRow,
  theirs: { rev: number; meta: string },
): Promise<VaultRow | null> {
  return await world.exclusive(async (held) => {
    const box = held?.vaults.get(sent.id)
    if (!box?.row.pending || box.row.meta !== sent.meta) return { answer: null }
    const meta = await mergedMeta(box, await vaultBaseOf(world.rows, sent.id), { key: box.key, meta: theirs.meta })
    if (meta === null) return { answer: null }
    const row = { ...box.row, rev: theirs.rev + 1, meta }
    return {
      change: { vaults: [row], meta: [vaultBaseMeta(sent.id, { rev: theirs.rev, meta: theirs.meta })] },
      answer: row,
    }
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
async function intoOwnVault(rows: DeviceRows, held: Held, now: ItemRow, envelope: Envelope): Promise<Change> {
  const mine = ({ vault }: HeldVault) => vault.role === 'owner' && !vault.shared && vault.id !== now.vault
  const own = [...held.vaults.values()].find(mine)?.row
  const vault = own ?? (await newVaultRow(held.opened, { name: 'Personal', color: 'purple', icon: 'home' }))
  const vaults = own ? [] : [vault]
  const put = { vault: vault.id, id: now.id, envelope: { ...envelope, folder: null } }
  const { change } = await sealPuts(rows, await heldWith(held, { vaults, items: [now] }), [put])
  const items = change.items.map((one) => (one.deleted ? { ...one, pending: false } : one))
  return { ...change, vaults, items }
}
async function itemGivenBack(world: SyncWorld, sent: ItemRow, moved?: ItemRow): Promise<Sent> {
  const { rows } = world
  return await world.exclusive(async (held) => {
    const box = held?.vaults.get(sent.vault)
    const now = await rows.item(sent.vault, sent.id)
    if (!held || !box || !now?.pending) return { answer: 'stuck' }
    const base = await itemBaseOf(rows, sent.vault, sent.id)
    const to = moved && (await rows.item(moved.vault, moved.id))
    const last = to ?? now
    const key = held.vaults.get(last.vault)?.key
    const mine = key && (await openedRow(key, last))
    if (!base?.body) {
      if (!mine) return { answer: 'stuck' }
      const { meta = [], ...change } = await intoOwnVault(rows, held, now, mine.envelope)
      return { change: { ...change, meta: [...meta, itemBaseMeta(sent.vault, sent.id, null)] }, answer: 'again' }
    }
    const theirs = { ...now, ...base, deleted: false, pending: false }
    const kept = await openedRow(box.key, theirs)
    const versions = to && key && kept ? await historyUnder(rows, key, to, kept.itemKey) : []
    if (mine && !(kept && holdsAll(kept.envelope, mine.envelope))) {
      versions.push(await keptUnder(sent.id, { ...mine, at: last.at }, kept?.itemKey ?? mine.itemKey))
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
function holdsAll(theirs: Envelope, mine: Envelope): boolean {
  const there = new Set(theirs.attachments.map((one) => one.id))
  return sameContent(mine.content, theirs.content) && mine.attachments.every((one) => there.has(one.id))
}
async function pushedVault(world: SyncWorld, first: VaultRow): Promise<Sent> {
  const { rows, api } = world
  let row = first
  let rev = (await vaultBaseOf(rows, row.id))?.rev ?? 0
  for (let tries = 0; tries < TRIES; tries++) {
    const answer = await api.putVault(
      row.id,
      rev === 0
        ? {
            rev,
            meta: row.meta,
            key: row.key,
            keyVersion: row.keyVersion,
            proof: row.proof ?? null,
            accepted: row.accepted ?? null,
          }
        : { rev, meta: row.meta },
    )
    if (answer.ok) return await settledVault(world, row, answer.value)
    if (answer.error === NOT_YOUR_ROLE) return await vaultGivenBack(world, row.id)
    if (answer.error !== STALE) return 'stuck'
    const current = currentVault(answer)
    if (!current || current.deleted) return 'again'
    const merged = await mergedVault(world, row, current)
    if (!merged) return 'again'
    row = merged
    rev = current.rev
  }
  return 'again'
}
async function settledVaultGone(world: SyncWorld, sent: VaultRow): Promise<void> {
  await world.exclusive(async () => {
    const inside = (await world.rows.items()).filter((one) => one.vault === sent.id)
    return {
      change: {
        vaults: [{ ...sent, pending: false }],
        items: inside.filter((one) => one.pending).map((one) => ({ ...one, pending: false })),
        meta: [vaultBaseMeta(sent.id, null), ...inside.map((one) => itemBaseMeta(one.vault, one.id, null))],
      },
      answer: undefined,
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
  await settledVaultGone(world, row)
  return 'sent'
}
async function settledItem(world: SyncWorld, sent: ItemRow, landed: Landed): Promise<'sent'> {
  return await world.exclusive(async () => {
    const meta = [itemBaseMeta(sent.vault, sent.id, { ...baseOf(sent), rev: landed.rev })]
    const now = await world.rows.item(sent.vault, sent.id)
    const settled = now?.pending && now.body === sent.body
    const items = settled ? [{ ...now, rev: landed.rev, at: landed.at, pending: false }] : []
    return { change: { meta, items }, answer: 'sent' }
  })
}
async function settledTombstone(world: SyncWorld, sent: ItemRow, rev: number | null): Promise<'sent'> {
  return await world.exclusive(async () => {
    const meta = [itemBaseMeta(sent.vault, sent.id, null)]
    const now = await world.rows.item(sent.vault, sent.id)
    const items = now?.pending && now.deleted ? [{ ...now, rev: rev ?? now.rev, pending: false }] : []
    return { change: { meta, items }, answer: 'sent' }
  })
}
function nextRevOf(rev: number, ...bodies: string[]): number {
  return bodies.map((one) => (sealedRevOf(one) ?? 0) + 1).reduce((high, one) => Math.max(high, one), rev)
}
async function mergedItem(world: SyncWorld, sent: ItemRow, current: WireItem): Promise<ItemRow | null> {
  return await world.exclusive(async (held) => {
    const box = held?.vaults.get(sent.vault)
    const now = await world.rows.item(sent.vault, sent.id)
    if (!box || !now?.pending || now.body !== sent.body) return { answer: null }
    if (current.deleted) {
      const meta = [itemBaseMeta(sent.vault, sent.id, { ...baseOf(current), key: '', body: '' })]
      return { change: { meta }, answer: { ...now, rev: current.rev + 1 } }
    }
    const mine = await openedRow(box.key, now)
    const theirs = await openedRow(box.key, current)
    if (!mine || !theirs) return { answer: null }
    const base = await itemBaseOf(world.rows, sent.vault, sent.id)
    const was = base ? await openedRow(box.key, { ...sent, ...base }) : null
    const merged = mergedEnvelope(was?.envelope ?? null, mine.envelope, theirs.envelope)
    const envelope = await attachmentsUnder(merged.envelope, sent.id, mine.itemKey, theirs.itemKey)
    const rev = current.rev + 1
    const at = { keyVersion: box.row.keyVersion, rev: nextRevOf(rev, now.body, current.body) }
    const sealed = await sealItem(box.key, sent.vault, sent.id, envelope, at, theirs.itemKey)
    const row = pendingRow(sent, { rev, keyVersion: box.row.keyVersion, at: now.at }, sealed)
    const lost = { mine: { ...mine, at: now.at }, theirs: { ...theirs, at: current.at } }
    const versions = await versionsOf(world.rows, box.key, sent, merged.lost ? [lost[merged.lost]] : [])
    const meta = [itemBaseMeta(sent.vault, sent.id, baseOf(current))]
    return { change: { items: [row], versions, meta }, answer: row }
  })
}
async function trashedOf(world: SyncWorld, row: ItemRow): Promise<boolean | undefined> {
  return await world.exclusive(async (held) => {
    const box = held?.vaults.get(row.vault)
    const opened = box ? await openedRow(box.key, row) : null
    return { answer: opened ? opened.envelope.trashed !== null : undefined }
  })
}
async function pushedItem(world: SyncWorld, first: ItemRow): Promise<Sent> {
  const { rows, api } = world
  let row = first
  let rev = (await itemBaseOf(rows, row.vault, row.id))?.rev ?? 0
  for (let tries = 0; tries < TRIES; tries++) {
    const trashed = await trashedOf(world, row)
    const answer = await api.putItem(row.vault, row.id, {
      rev,
      key: row.key,
      body: row.body,
      keyVersion: row.keyVersion,
      ...(trashed === undefined ? {} : { trashed }),
    })
    if (answer.ok) return await settledItem(world, row, answer.value)
    if (answer.error === NOT_YOUR_ROLE) return await itemGivenBack(world, row)
    if (answer.error === ROTATED) return 'again'
    if (answer.error !== STALE) return 'stuck'
    const current = currentItem(answer)
    if (!current) return 'stuck'
    const merged = await mergedItem(world, row, current)
    if (!merged) return 'again'
    row = merged
    rev = current.rev
  }
  return 'again'
}
async function revived(world: SyncWorld, sent: ItemRow, current: WireItem): Promise<void> {
  await world.exclusive(async () => {
    const now = await world.rows.item(sent.vault, sent.id)
    if (!now?.pending || !now.deleted) return { answer: undefined }
    const meta = [itemBaseMeta(sent.vault, sent.id, baseOf(current))]
    return { change: { items: [{ ...current, pending: false }], meta }, answer: undefined }
  })
}
async function pushedTombstone(world: SyncWorld, row: ItemRow): Promise<Sent> {
  const base = await itemBaseOf(world.rows, row.vault, row.id)
  if (!base || base.body === '') return await settledTombstone(world, row, null)
  const answer = await world.api.deleteItem(row.vault, row.id, base.rev)
  if (answer.ok) return await settledTombstone(world, row, answer.value.rev)
  if (answer.error === NOT_YOUR_ROLE) return await itemGivenBack(world, row)
  if (answer.error === NO_SUCH_ITEM) return await settledTombstone(world, row, null)
  if (answer.error !== STALE) return 'stuck'
  const current = currentItem(answer)
  if (!current || current.deleted) return await settledTombstone(world, row, current?.rev ?? null)
  await revived(world, row, current)
  return 'sent'
}
async function pushedMove(world: SyncWorld, from: ItemRow, to: ItemRow): Promise<Sent> {
  const base = await itemBaseOf(world.rows, from.vault, from.id)
  if (!base || base.body === '') return await pushedItem(world, to)
  const answer: Answer<Landed> = await world.api.moveItem(from.vault, from.id, {
    to: to.vault,
    rev: base.rev,
    key: to.key,
    body: to.body,
    keyVersion: to.keyVersion,
  })
  if (answer.ok) {
    await settledTombstone(world, from, base.rev + 1)
    return await settledItem(world, to, answer.value)
  }
  if (answer.error === ROTATED) return 'again'
  if (answer.error === NOT_YOUR_ROLE) return await itemGivenBack(world, from, to)
  const made = await pushedItem(world, to)
  if (made !== 'sent') return made
  return await pushedTombstone(world, from)
}
function worst(a: Sent, b: Sent): Sent {
  if (a === 'stuck' || b === 'stuck') return 'stuck'
  return a === 'again' || b === 'again' ? 'again' : 'sent'
}
async function pushedItems(world: SyncWorld, gone: ReadonlySet<string>): Promise<Sent> {
  const waiting = (await world.rows.items()).filter((one) => one.pending && !gone.has(one.vault))
  const live = new Map(waiting.filter((one) => !one.deleted).map((one) => [one.id, one]))
  const moved = new Set<string>()
  let all: Sent = 'sent'
  for (const row of waiting) {
    if (!row.deleted) continue
    const to = live.get(row.id)
    if (to && to.vault !== row.vault && !(await itemBaseOf(world.rows, to.vault, to.id))) {
      moved.add(row.id)
      all = worst(all, await pushedMove(world, row, to))
      continue
    }
    all = worst(all, await pushedTombstone(world, row))
  }
  for (const row of live.values()) {
    if (!moved.has(row.id)) all = worst(all, await pushedItem(world, row))
  }
  return all
}
export async function pushed(world: SyncWorld): Promise<Pushed> {
  const keyring = await pushedKeyring(world)
  if (keyring !== 'pushed') return keyring
  const vaults = (await world.rows.vaults()).filter((one) => one.pending)
  let all: Sent = 'sent'
  for (const row of vaults) {
    all = worst(all, row.deleted ? await pushedVaultGone(world, row) : await pushedVault(world, row))
  }
  const gone = new Set(vaults.filter((one) => one.deleted).map((one) => one.id))
  all = worst(all, await pushedItems(world, gone))
  if (world.files) all = worst(all, await (await import('./file-sync')).pushedFiles(world))
  return all === 'sent' ? 'pushed' : all
}
