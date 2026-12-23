import { openVault, sealedRevOf, sealItem, sealVault, unwrapVaultKey } from '@orden/pass/keys'
import type { VaultMeta } from '@orden/pass/types'
import type { Accepted, Changes, ItemRow as WireItem, VaultRow as WireVault } from '@orden/pass/wire'
import { forgottenItemFiles } from './file-queue'
import type { Change, Done, ItemRow, VaultRow, VersionRow } from './local'
import { KEPT_AFTER_DELETE, refOf } from './local'
import { mergedFields } from './merge'
import { rekeyed } from './rekey'
import type { Held, HeldVault } from './rows'
import { heldWith, metaOf, openedRow, sameContent, tombstoneOf, versionOf } from './rows'
import type { SyncWorld } from './sync-world'
import type { VaultBase } from './synced'
import {
  accountKeyringMeta,
  baseOf,
  cursorMeta,
  invitesMeta,
  itemBaseMeta,
  itemBaseOf,
  keyringBaseMeta,
  vaultBaseMeta,
  vaultBaseOf,
} from './synced'
import type { TrustReason } from './trust-problem'
import { keptPin, vaultDistrust } from './vault-trust'

export type Pulled = 'pulled' | 'conflict' | 'deferred'
interface Applying {
  world: SyncWorld
  held: Held | null
  change: Required<Omit<Change, 'keyring' | 'files' | 'dropFiles'>>
  pub: string
  was: Map<string, Uint8Array<ArrayBuffer>>
}
function applying(world: SyncWorld, held: Held | null, pub: string): Applying {
  return {
    world,
    held,
    change: { vaults: [], items: [], versions: [], dropVersions: [], meta: [] },
    pub,
    was: new Map(),
  }
}
function distrusted(doing: Applying, vault: string, item: string | null, reason: TrustReason) {
  doing.world.distrusted?.({ vault, item, reason })
}
function isReplayed(local: string, incoming: string): boolean {
  const kept = sealedRevOf(local)
  if (kept === null) return false
  const sent = sealedRevOf(incoming)
  return sent === null || sent < kept
}
function deviceVaultOf(row: WireVault, key: string, pub: string, accepted: Accepted | null): VaultRow {
  return {
    id: row.id,
    rev: row.rev,
    meta: row.meta,
    key,
    keyVersion: row.keyVersion,
    role: row.role,
    owner: row.owner ? pub : '',
    members: row.members,
    pending: false,
    deleted: false,
    proof: row.proof,
    accepted,
    handovers: row.handovers,
  }
}
async function openedMeta(key: Uint8Array<ArrayBuffer>, id: string, sealed: string): Promise<VaultMeta | null> {
  try {
    return await openVault(key, id, sealed)
  } catch {
    return null
  }
}
export async function mergedMeta(
  { key, row, vault }: HeldVault,
  base: VaultBase | null,
  theirs: { key: Uint8Array<ArrayBuffer>; meta: string },
): Promise<string | null> {
  const their = await openedMeta(theirs.key, row.id, theirs.meta)
  if (!their) return null
  const was = base ? await openedMeta(key, row.id, base.meta) : null
  return await sealVault(theirs.key, row.id, mergedFields(was, metaOf(vault), their))
}
async function goneVault({ world, change }: Applying, local: VaultRow): Promise<void> {
  change.vaults.push({ ...local, pending: false, deleted: true })
  const at = Date.now()
  for (const one of await world.rows.items()) {
    if (one.vault !== local.id || one.deleted) continue
    change.items.push({ ...tombstoneOf(one, at), rev: one.rev, pending: false })
    change.dropVersions.push(one)
    change.meta.push(itemBaseMeta(one.vault, one.id, null))
  }
  change.meta.push(vaultBaseMeta(local.id, null))
}
async function rekeyedInside(
  { world: { rows }, change }: Applying,
  vault: string,
  from: Uint8Array<ArrayBuffer>,
  to: Uint8Array<ArrayBuffer>,
  keyVersion: number,
): Promise<void> {
  for (const one of await rows.items()) {
    if (one.vault !== vault || one.deleted) continue
    for (const version of await rows.versions(vault, one.id)) {
      const key = await rekeyed([from], to, vault, one.id, version.key)
      if (key !== null) change.versions.push({ ...version, key })
    }
    const mine = one.pending && one.keyVersion < keyVersion ? await openedRow(from, one) : null
    if (!mine) continue
    const at = { keyVersion, rev: mine.rev ?? one.rev }
    const { key, body } = await sealItem(to, vault, one.id, mine.envelope, at, mine.itemKey)
    change.items.push({ ...one, key, body, keyVersion })
    const base = await itemBaseOf(rows, vault, one.id)
    const baseKey = base && (await rekeyed([from], to, vault, one.id, base.key))
    if (base && baseKey) change.meta.push(itemBaseMeta(vault, one.id, { ...base, key: baseKey }))
  }
}
async function appliedVault(doing: Applying, row: WireVault, local: VaultRow | undefined): Promise<Pulled> {
  const { world, held, change } = doing
  if (row.deleted) {
    if (local && !(local.deleted && !local.pending)) await goneVault(doing, local)
    return 'pulled'
  }
  if (row.key === null) return 'pulled'
  if (local?.pending && (local.deleted || row.keyVersion <= local.keyVersion)) return 'pulled'
  if (local && row.keyVersion < local.keyVersion) {
    distrusted(doing, row.id, null, 'older')
    return 'pulled'
  }
  const renewed = local?.keyVersion !== row.keyVersion || row.key !== local.key
  if (renewed && !held) return 'deferred'
  const me = held?.opened.signer?.pub ?? null
  const before = held?.vaults.get(row.id)
  const key = held && (await unwrapVaultKey(row.key, held.opened.pair, row.id).catch(() => null))
  if (held && renewed) {
    if (key === null) {
      distrusted(doing, row.id, null, local ? 'swapped' : 'unasked')
      return 'pulled'
    }
    const problem = await vaultDistrust(me, row, key, local, before?.key)
    if (problem) {
      distrusted(doing, row.id, null, problem)
      return 'pulled'
    }
  }
  const next = deviceVaultOf(row, row.key, doing.pub, await keptPin(me, row, local))
  if (local?.pending) {
    const theirs = key && { key, meta: row.meta }
    const meta = before && theirs ? await mergedMeta(before, await vaultBaseOf(world.rows, row.id), theirs) : null
    if (meta === null) return 'pulled'
    change.vaults.push({ ...next, meta, rev: row.rev + 1, pending: true })
  } else change.vaults.push(next)
  change.meta.push(vaultBaseMeta(row.id, { rev: row.rev, meta: row.meta }))
  if (local && before && key && row.keyVersion > local.keyVersion) {
    doing.was.set(row.id, before.key)
    await rekeyedInside(doing, row.id, before.key, key, row.keyVersion)
  }
  return 'pulled'
}
async function versionOfOld(doing: Applying, local: ItemRow, row: WireItem): Promise<VersionRow[]> {
  const box = doing.held?.vaults.get(local.vault)
  if (!box || local.deleted || local.rev === row.rev) return []
  const old = doing.was.get(local.vault)
  const keys = old ? [box.key, old] : [box.key]
  const key = await rekeyed(keys, box.key, local.vault, local.id, local.key)
  if (key === null) return []
  const was = await openedRow(box.key, { ...local, key })
  const now = await openedRow(box.key, row)
  if (!was || !now || sameContent(was.envelope.content, now.envelope.content)) return []
  return [await versionOf(box.key, local, local.rev, was)]
}
async function lastVersionOf(held: Held | null, local: ItemRow): Promise<VersionRow[]> {
  const box = held?.vaults.get(local.vault)
  const was = box ? await openedRow(box.key, local) : null
  return box && was ? [await versionOf(box.key, local, local.rev, was)] : []
}
async function forgottenHistory({ world: { rows }, change }: Applying): Promise<void> {
  const before = Date.now() - KEPT_AFTER_DELETE
  for (const one of await rows.items()) {
    if (!one.deleted || one.pending || one.at >= before) continue
    if ((await rows.versions(one.vault, one.id)).length) change.dropVersions.push(one)
  }
}
async function forgottenFiles({ world: { rows }, change }: Applying): Promise<Change> {
  const all = new Map([...(await rows.items()), ...change.items].map((one) => [refOf(one), one]))
  const live = new Set([...all.values()].filter((one) => !one.deleted).map((one) => one.id))
  const gone = change.items.filter((one) => !live.has(one.id)).map((one) => one.id)
  return await forgottenItemFiles(rows, gone)
}
async function appliedItem(doing: Applying, row: WireItem): Promise<void> {
  const { world, change } = doing
  const local = await world.rows.item(row.vault, row.id)
  if (local?.pending) return
  if (local && !local.deleted && !row.deleted && isReplayed(local.body, row.body)) {
    distrusted(doing, row.vault, row.id, 'replayed')
    return
  }
  if (row.deleted) {
    if (!local || local.deleted) return
    change.versions.push(...(await lastVersionOf(doing.held, local)))
    change.items.push({ ...tombstoneOf(local, Date.now()), rev: row.rev, pending: false })
    change.meta.push(itemBaseMeta(row.vault, row.id, null))
    return
  }
  if (local) change.versions.push(...(await versionOfOld(doing, local, row)))
  change.items.push({ ...row, pending: false })
  change.meta.push(itemBaseMeta(row.vault, row.id, baseOf(row)))
}
export async function appliedChanges(
  world: SyncWorld,
  held: Held | null,
  changes: Changes,
  inside: readonly WireItem[],
): Promise<Done<Pulled>> {
  const { rows } = world
  const local = await rows.keyring()
  const theirs = changes.keyring
  if (theirs && local && local.keyring.pub !== theirs.keyring.pub) {
    return { change: { meta: [accountKeyringMeta(theirs)] }, answer: 'conflict' }
  }
  const signing = local?.keyring.sign?.pub
  const takes = theirs && !local?.pending && (signing === undefined || theirs.keyring.sign?.pub === signing)
  const keyring: Change = takes
    ? {
        keyring: { keyring: theirs.keyring, rev: theirs.rev, pending: false },
        meta: [keyringBaseMeta(theirs.rev)],
      }
    : {}
  const doing = applying(world, held, (keyring.keyring ?? local)?.keyring.pub ?? '')
  const { change } = doing
  const vaults = new Map((await rows.vaults()).map((one) => [one.id, one]))
  for (const row of changes.vaults) {
    if ((await appliedVault(doing, row, vaults.get(row.id))) === 'deferred') {
      return { change: keyring, answer: 'deferred' }
    }
  }
  doing.held = held && (await heldWith(held, change))
  const taken = new Set(change.vaults.map((one) => one.id))
  for (const row of changes.items) await appliedItem(doing, row)
  for (const row of inside) if (taken.has(row.vault)) await appliedItem(doing, row)
  await forgottenHistory(doing)
  const { dropFiles = [], meta = [] } = await forgottenFiles(doing)
  const kept = [invitesMeta(changes.invites), cursorMeta({ account: world.account, seq: changes.seq })]
  return {
    change: { ...change, ...keyring, dropFiles, meta: [...(keyring.meta ?? []), ...change.meta, ...meta, ...kept] },
    answer: 'pulled',
  }
}
