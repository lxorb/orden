import { openVault, sealItem, sealVault, unwrapVaultKey } from '@orden/pass/keys'
import type { VaultMeta } from '@orden/pass/types'
import type { Accepted, Changes, ItemRow as WireItem, VaultRow as WireVault } from '@orden/pass/wire'
import { forgottenItemFiles, type FileWaiting } from './file-queue'
import type { Change, Done, ItemRow, Meta, VaultRow } from './local'
import { KEPT_AFTER_DELETE, refOf } from './local'
import { mergedFields } from './merge'
import { keptUnsent, unsentAmong } from './own-vault'
import { rekeyed } from './rekey'
import type { Held, HeldVault } from './rows'
import { heldWith, isReplayed, metaOf, openedRow, openedVault, replacedVersion, tombstoneOf } from './rows'
import { mayEdit } from './share-rules'
import type { Exchange } from './sync-world'
import type { VaultBase } from './synced'
import {
  accountKeyringMeta,
  baseOf,
  cursorMeta,
  invitesMeta,
  itemBaseMeta,
  itemBaseOf,
  replacedMeta,
  replacedOf,
  vaultBaseMeta,
  vaultBaseOf,
} from './synced'
import type { TrustReason } from './trust-problem'
import { isLeft, keptPin, vaultDistrust } from './vault-trust'

export type Pulled = 'pulled' | 'conflict' | 'deferred'
interface Applying {
  world: Exchange
  held: Held | null
  change: Required<Pick<Change, 'vaults' | 'items' | 'versions' | 'dropVersions' | 'files' | 'meta'>>
  pub: string
  resealed: Map<string, ItemRow>
  replaced: ItemRow[]
  kept: ReadonlySet<string>
}
function applying(world: Exchange, held: Held | null, pub: string): Applying {
  return {
    world,
    held,
    change: { vaults: [], items: [], versions: [], dropVersions: [], files: [], meta: [] },
    pub,
    resealed: new Map(),
    replaced: [],
    kept: new Set(),
  }
}
function distrusted(doing: Applying, vault: string, item: string | null, reason: TrustReason) {
  doing.world.distrusted?.({ vault, item, reason })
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
    ...(row.renew ? { renew: true } : {}),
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
  const merged = mergedFields(was, metaOf(vault), their)
  return await sealVault(theirs.key, row.id, { ...merged, people: their.people })
}
async function goneRows(
  { world, held, change }: Applying,
  vaults: readonly VaultRow[],
  items: readonly WireItem[],
): Promise<FileWaiting[] | 'deferred'> {
  const gone = new Set(vaults.map((one) => one.id))
  const here = await world.rows.items()
  const all = here.filter((one) => gone.has(one.vault))
  const inside = all.filter((one) => !one.deleted || one.pending)
  const ends = new Set(items.filter((one) => one.deleted && !gone.has(one.vault)).map(refOf))
  const lost = here.filter((one) => ends.has(refOf(one)) && !one.pending)
  const lasting = [...here, ...items].filter((one) => !one.deleted && !ends.has(refOf(one)))
  const moved = new Set(lasting.map((one) => one.id))
  const unsent = [...(await unsentAmong(world, all)), ...(await unsentAmong(world, lost, moved))]
  if (!held && unsent.length) return 'deferred'
  const at = Date.now()
  change.vaults.push(...vaults.map((one) => ({ ...one, pending: false, deleted: true })))
  change.items.push(...inside.map((one) => ({ ...tombstoneOf(one, at), rev: one.rev, pending: false })))
  change.dropVersions.push(...all)
  change.meta.push(...vaults.map((one) => vaultBaseMeta(one.id, null)))
  change.meta.push(...inside.flatMap((one) => itemBaseMeta(one.vault, one.id, null)))
  if (!held) return []
  const kept = await keptUnsent(world, held, gone, unsent)
  change.vaults.push(...(kept.change.vaults ?? []))
  change.items.push(...(kept.change.items ?? []))
  change.versions.push(...(kept.change.versions ?? []))
  change.files.push(...(kept.change.files ?? []))
  return kept.waiting
}
async function rekeyedInside(
  { world: { rows }, change, resealed }: Applying,
  vault: string,
  from: Uint8Array<ArrayBuffer>,
  to: Uint8Array<ArrayBuffer>,
  keyVersion: number,
): Promise<void> {
  for (const one of await rows.items()) {
    if (one.vault !== vault) continue
    for (const version of await rows.versions(vault, one.id)) {
      const key = await rekeyed(from, to, vault, one.id, version.key)
      if (key !== null) change.versions.push({ ...version, key })
    }
    const base = await itemBaseOf(rows, vault, one.id)
    const baseKey = base && (await rekeyed(from, to, vault, one.id, base.key))
    if (base && baseKey) change.meta.push(...itemBaseMeta(vault, one.id, { ...base, key: baseKey }))
    const mine = !one.deleted && one.keyVersion < keyVersion ? await openedRow(from, one) : null
    if (!mine) continue
    const at = { keyVersion, rev: mine.rev ?? one.rev }
    const { key, body } = await sealItem(to, vault, one.id, mine.envelope, at, mine.itemKey)
    const now = { ...one, key, body, keyVersion }
    resealed.set(refOf(one), now)
    change.items.push(now)
  }
}
async function appliedVault(doing: Applying, row: WireVault, local: VaultRow | undefined): Promise<boolean> {
  const { world, held, change } = doing
  if (row.deleted || row.key === null) return true
  if (local?.pending && row.keyVersion <= local.keyVersion) return true
  if (local && row.keyVersion < local.keyVersion) {
    distrusted(doing, row.id, null, 'older')
    return true
  }
  const renewed = local?.keyVersion !== row.keyVersion || row.key !== local.key
  if (renewed && !held) return false
  const me = held?.opened.signer?.pub ?? null
  const before = held && local && !isLeft(local) ? await openedVault(held, local) : null
  const key = held && (await unwrapVaultKey(row.key, held.opened.pair, row.id).catch(() => null))
  if (held && renewed) {
    if (key === null) {
      distrusted(doing, row.id, null, local ? 'swapped' : 'unasked')
      return true
    }
    const problem = await vaultDistrust(me, row, key, local, before?.key)
    if (problem) {
      distrusted(doing, row.id, null, problem)
      return true
    }
  }
  const next = deviceVaultOf(row, row.key, doing.pub, await keptPin(me, row, local))
  const isClosing = local?.pending === true && local.deleted
  const meta =
    local?.pending && !isClosing && before && key
      ? await mergedMeta(before, await vaultBaseOf(world.rows, row.id), { key, meta: row.meta })
      : null
  const mine = isClosing ? { ...next, pending: true, deleted: true } : next
  change.vaults.push(meta === null ? mine : { ...next, meta, rev: row.rev + 1, pending: true })
  change.meta.push(vaultBaseMeta(row.id, { rev: row.rev, meta: row.meta }))
  if (local && before && key && row.keyVersion > local.keyVersion) {
    await rekeyedInside(doing, row.id, before.key, key, row.keyVersion)
  }
  return true
}
async function forgottenHistory({ world: { rows }, change }: Applying): Promise<void> {
  const before = Date.now() - KEPT_AFTER_DELETE
  for (const one of await rows.items()) {
    if (!one.deleted || one.pending || one.at >= before) continue
    if ((await rows.versions(one.vault, one.id)).length) change.dropVersions.push(one)
  }
}
async function forgottenFiles({ world: { rows }, change }: Applying, copied: readonly FileWaiting[]): Promise<Change> {
  const all = new Map([...(await rows.items()), ...change.items].map((one) => [refOf(one), one]))
  const live = new Set([...all.values()].filter((one) => !one.deleted).map((one) => one.id))
  const gone = change.items.filter((one) => !live.has(one.id)).map((one) => one.id)
  return await forgottenItemFiles(rows, gone, copied)
}
async function intoHistory({ world, held, change, replaced }: Applying, was: ItemRow, now: WireItem): Promise<void> {
  const box = held?.vaults.get(was.vault)
  if (box) change.versions.push(...(await replacedVersion(world.rows, box, was, now)))
  else replaced.push(was)
}
async function isRefused(doing: Applying, known: ItemRow, row: WireItem): Promise<boolean> {
  const { world, change } = doing
  if (row.deleted || !isReplayed(known.body, row.body)) return false
  const vault = [...change.vaults, ...(await world.rows.vaults())].find((one) => one.id === row.vault)
  if (vault && known.keyVersion < vault.keyVersion) return false
  distrusted(doing, row.vault, row.id, 'replayed')
  if (!mayEdit(vault)) return true
  change.items.push({ ...known, pending: true })
  change.meta.push(...itemBaseMeta(row.vault, row.id, { ...baseOf(known), rev: row.rev }))
  await intoHistory(doing, { ...row, pending: false }, known)
  return true
}
async function appliedItem(doing: Applying, row: WireItem): Promise<void> {
  const { world, change, resealed, kept } = doing
  const local = resealed.get(refOf(row)) ?? (await world.rows.item(row.vault, row.id))
  if (!row.deleted) world.gone.delete(refOf(row))
  if (local?.pending || kept.has(refOf(row))) return
  const known = local && !local.deleted ? local : null
  if (row.deleted && !known) return
  if (known && (await isRefused(doing, known, row))) return
  const gone = known && row.deleted ? { ...tombstoneOf(known, Date.now()), rev: row.rev } : null
  change.items.push({ ...(gone ?? row), pending: false })
  if (known) await intoHistory(doing, known, row)
  change.meta.push(...itemBaseMeta(row.vault, row.id, gone ? null : baseOf(row)))
}
async function replacedLocked({ world, replaced }: Applying): Promise<Meta[]> {
  if (!replaced.length) return []
  const oldestLast = [...(await replacedOf(world.rows)), ...replaced].reverse()
  return [replacedMeta([...new Map(oldestLast.map((one) => [refOf(one), one])).values()])]
}
export async function appliedChanges(
  world: Exchange,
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
  const keyring: Change = takes ? { keyring: { keyring: theirs.keyring, rev: theirs.rev, pending: false } } : {}
  const doing = applying(world, held, (keyring.keyring ?? local)?.keyring.pub ?? '')
  const { change } = doing
  const vaults = new Map((await rows.vaults()).map((one) => [one.id, one]))
  for (const row of changes.vaults) {
    if (!(await appliedVault(doing, row, vaults.get(row.id)))) return { change: keyring, answer: 'deferred' }
  }
  doing.held = held && (await heldWith(held, change))
  const closed = new Set(changes.vaults.filter((one) => one.deleted).map((one) => one.id))
  const gone = [...vaults.values()].filter((one) => closed.has(one.id) && (!one.deleted || one.pending))
  const copied = await goneRows(doing, gone, changes.items)
  if (copied === 'deferred') return { change: keyring, answer: 'deferred' }
  doing.held = doing.held && (await heldWith(doing.held, change))
  doing.kept = new Set(change.items.filter((one) => one.pending).map(refOf))
  const taken = new Set(change.vaults.map((one) => one.id))
  for (const row of [...changes.items, ...inside.filter((one) => taken.has(one.vault))]) await appliedItem(doing, row)
  await forgottenHistory(doing)
  const { dropFiles = [], meta = [] } = await forgottenFiles(doing, copied)
  const cursor = cursorMeta({ account: world.account, seq: changes.seq })
  const kept = [...(await replacedLocked(doing)), invitesMeta(changes.invites), cursor]
  return {
    change: { ...change, ...keyring, dropFiles, meta: [...change.meta, ...meta, ...kept] },
    answer: 'pulled',
  }
}
