import { mergedKeyring } from '@orden/pass/keyring'
import type { Attachment } from '@orden/pass/types'
import type { ItemRow as WireItem, KeyringRow as AccountKeyring } from '@orden/pass/wire'
import { itemRowIn, keyringRowIn, vaultRowIn } from '@orden/pass/wire'
import { refOf, type ItemRef, type ItemRow, type KeyringRow, type VaultRow } from './local'
import { forgottenItemFiles, queuedUploads, unsentFiles } from './file-queue'
import { mergedEnvelope, type Merged } from './merge'
import { accountHolds, mergedRow } from './one-place'
import { keptAnew, keptUnsent } from './own-vault'
import { mergedMeta } from './pull'
import { itemsBack } from './removed'
import { historyUnder, holdsAll, keptUnder, openedRow, openedVault, replacedIn, tombstoneOf, versionsOf } from './rows'
import type { Landed } from './sync'
import { NO_SUCH_ITEM, NOT_YOUR_ROLE, OWNER_STAYS, ROTATED, saidOf, STALE, TAKEN } from './sync'
import type { Exchange, SyncWorld } from './sync-world'
import {
  accountKeyringMeta,
  baseOf,
  cursorMeta,
  itemAskedMeta,
  itemAskedOf,
  itemBaseMeta,
  itemBaseOf,
  pastSeen,
  keyringBaseMeta,
  keyringBaseOf,
  supersededMeta,
  vaultBaseMeta,
  vaultBaseOf,
  type ItemBase,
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
async function pastSeenHere(world: SyncWorld, row: WireItem): Promise<number> {
  const past = await pastSeen(world.rows, row)
  if (past < 0) world.distrusted?.({ vault: row.vault, item: row.id, reason: 'replayed' })
  return past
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
  return await world.whole(async (held) => {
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
      const { change, waiting } = await keptUnsent(world, held, new Set([sent.vault, last.vault]), [last])
      const items = [{ ...tombstoneOf(last, Date.now()), pending: false }, ...(change.items ?? [])]
      const files = await forgottenItemFiles(rows, [], waiting)
      const meta = [...files.meta, ...itemBaseMeta(sent.vault, sent.id, null), readAgain(world)]
      return { change: { ...change, items, meta }, answer: 'again' }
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
        meta: [vaultBaseMeta(sent.id, null), ...inside.flatMap((one) => itemBaseMeta(one.vault, one.id, null))],
      },
      answer: 'sent',
    }
  })
}
async function pushedVaultGone(world: SyncWorld, row: VaultRow): Promise<Sent> {
  const answer =
    row.role === 'owner' ? await world.api.deleteVault(row.id) : await world.api.leaveVault(row.id, world.email)
  if (!answer.ok && (answer.error === NOT_YOUR_ROLE || answer.error === OWNER_STAYS)) {
    return await vaultGivenBack(world, row.id)
  }
  if (!answer.ok && answer.status !== 404) return 'stuck'
  return await settledVaultGone(world, row)
}
async function settledItem(world: SyncWorld, sent: ItemRow, landed: Landed): Promise<Sent> {
  return await world.exclusive(async () => {
    const meta = itemBaseMeta(sent.vault, sent.id, { ...baseOf(sent), rev: landed.rev })
    const now = await world.rows.item(sent.vault, sent.id)
    const settled = now?.pending && now.body === sent.body
    const items = settled ? [{ ...now, rev: landed.rev, at: landed.at, pending: false }] : []
    return { change: { meta, items }, answer: 'sent' }
  })
}
async function settledTombstone(world: SyncWorld, sent: ItemRow, rev: number | null): Promise<Sent> {
  return await world.exclusive(async () => {
    const isKnown = await itemBaseOf(world.rows, sent.vault, sent.id)
    const meta = [...itemBaseMeta(sent.vault, sent.id, 'deleted'), ...(isKnown ? [] : [readAgain(world)])]
    const now = await world.rows.item(sent.vault, sent.id)
    const items = now?.pending && now.deleted ? [{ ...now, rev: rev ?? now.rev, pending: false }] : []
    return { change: { meta, items }, answer: 'sent' }
  })
}
async function mergedItem(world: Exchange, sent: ItemRow, theirs: WireItem, at: ItemRef): Promise<Sent> {
  const { rows } = world
  return await world.exclusive(async (held) => {
    const box = held?.vaults.get(sent.vault)
    const left = (await rows.vaults()).find((one) => one.id === at.vault)
    const from = held && left && (await openedVault(held, left))
    const now = await rows.item(sent.vault, sent.id)
    if (!box || !from || !now?.pending || now.body !== sent.body) return { answer: 'again' }
    const current = { ...theirs, vault: at.vault, id: at.id }
    const ours = await openedRow(box.key, now)
    const yours = await openedRow(from.key, current)
    if (!ours || !yours) return { answer: 'again' }
    const base = await itemBaseOf(rows, at.vault, at.id)
    const isOld = (await pastSeenHere(world, current)) < 0
    const was = base ? await openedRow(from.key, { ...current, ...base }) : null
    const isMoved = at.vault !== sent.vault
    const there = isMoved ? { ...yours.envelope, folder: ours.envelope.folder } : yours.envelope
    const { envelope, lost }: Merged = isOld
      ? { envelope: ours.envelope, lost: 'theirs' }
      : mergedEnvelope(was?.envelope ?? null, ours.envelope, there)
    const mine = { ...ours, at: now.at, body: now.body }
    const other = { ...yours, at: current.at, body: current.body }
    const rev = (isMoved ? now.rev : current.rev) + 1
    const row = await mergedRow(box, sent.id, rev, envelope, isMoved || isOld ? [mine, other] : [other, mine])
    const kept = replacedIn(envelope, mine)
    if (lost === 'theirs') kept.push(other)
    const versions = await versionsOf(rows, box.key, sent, kept)
    const meta = itemBaseMeta(at.vault, at.id, { ...baseOf(isOld && base ? base : current), rev: current.rev })
    return { change: { items: [row], versions, meta }, answer: 'again' }
  })
}
async function asking(world: Exchange, row: ItemRow, rev = 0): Promise<ItemBase> {
  const asked = { ...baseOf(row), rev }
  return await world.exclusive(() => Promise.resolve({ change: { meta: [itemAskedMeta(row, asked)] }, answer: asked }))
}
async function answered(world: Exchange, at: ItemRow, asked: ItemBase): Promise<void> {
  const all = await world.api.allVaultItems(at.vault).catch((error: unknown) => {
    if (saidOf(error)?.status === 404) return []
    throw error
  })
  const there = all.find((one) => one.id === at.id && !one.deleted)
  if (there?.rev === 1 && there.body !== asked.body && (await pastSeenHere(world, there)) > 0) {
    await revived(world, at, there)
    return
  }
  const meta = itemBaseMeta(at.vault, at.id, there ? { ...asked, rev: 1 } : null)
  await world.exclusive(() => Promise.resolve({ change: { meta }, answer: undefined }))
}
type SentWith = { trashed?: boolean } | 'again' | 'stuck'
async function sentWith(world: SyncWorld, sent: ItemRow, isKnown: boolean): Promise<SentWith> {
  return await world.exclusive<SentWith>(async (held) => {
    const box = held?.vaults.get(sent.vault)
    const opened = box ? await openedRow(box.key, sent) : null
    if (!box || !opened) {
      const cameFrom = (one: ItemRow) => one.id === sent.id && one.vault !== sent.vault
      return { answer: isKnown || !(await world.rows.items()).some(cameFrom) ? {} : 'stuck' }
    }
    const { envelope } = opened
    const waiting = await unsentFiles(world.rows, sent.id)
    const settled = isKnown ? [] : envelope.attachments.filter((one) => !waiting.has(one.id))
    if (!settled.length) return { answer: { trashed: envelope.trashed !== null } }
    const now = await world.rows.item(sent.vault, sent.id)
    if (!now?.pending || now.body !== sent.body) return { answer: 'again' }
    const here = await filesHere(world, sent.id, settled)
    const lost = new Set(settled.filter((one) => !here.has(one.id)))
    const attachments = envelope.attachments.filter((one) => !lost.has(one))
    const side = { ...opened, at: now.at, body: now.body }
    const row = await mergedRow(box, sent.id, now.rev + 1, { ...envelope, attachments }, [side, side])
    return { change: { items: [row], meta: [await queuedUploads(world.rows, sent.id, here)] }, answer: 'again' }
  })
}
async function filesHere(world: SyncWorld, item: string, files: readonly Attachment[]): Promise<Map<string, number>> {
  const kept = await world.files?.()
  const here = new Map<string, number>()
  for (const { id } of files) {
    const parts = (await kept?.parts(item, id)) ?? []
    if (parts.length && parts.length === parts[0]?.parts) here.set(id, parts.length)
  }
  return here
}
async function pushedItem(world: Exchange, row: ItemRow): Promise<Sent> {
  if (world.gone.has(refOf(row))) return await lastedAnew(world, row)
  const base = await itemBaseOf(world.rows, row.vault, row.id)
  const also = await sentWith(world, row, base !== null)
  if (typeof also === 'string') return also
  const write = await asking(world, row, base?.rev)
  const answer = await world.api.putItem(row.vault, row.id, { ...write, ...also })
  if (answer.ok) return await settledItem(world, row, answer.value)
  if (answer.error === NOT_YOUR_ROLE) return await itemGivenBack(world, row)
  if (answer.error === ROTATED) return 'again'
  return await metItem(world, row, row, answer)
}
async function lastedAnew(world: Exchange, sent: ItemRow): Promise<Sent> {
  return await world.whole(async (held) => {
    const now = await world.rows.item(sent.vault, sent.id)
    if (!now?.pending || now.deleted) return { answer: 'again' }
    const box = held?.vaults.get(sent.vault)
    const mine = box && (await openedRow(box.key, now))
    if (!held || !mine) return { answer: 'stuck' }
    const { meta = [], ...change } = await keptAnew(world, held, now, mine)
    return { change: { ...change, meta: [...meta, ...itemBaseMeta(sent.vault, sent.id, 'deleted')] }, answer: 'again' }
  })
}
async function metItem(
  world: Exchange,
  sent: ItemRow,
  at: ItemRef,
  { error, current: said }: { error: string; current: unknown },
): Promise<Sent> {
  if (error !== STALE) return 'stuck'
  const current = itemRowIn(said)
  if (current && !current.deleted) {
    world.gone.delete(refOf(at))
    return await mergedItem(world, sent, current, at)
  }
  if (!current && said !== null) return 'stuck'
  world.gone.add(refOf(at))
  return 'again'
}
async function revived(world: SyncWorld, sent: ItemRow, current: WireItem): Promise<Sent> {
  return await world.exclusive(async () => {
    const now = await world.rows.item(sent.vault, sent.id)
    if (!now?.pending || !now.deleted) return { answer: 'sent' }
    const meta = itemBaseMeta(sent.vault, sent.id, baseOf(current))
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
  const isOwn = (await itemAskedOf(world.rows, row))?.body === current.body
  const past = await pastSeenHere(world, current)
  if (!isOwn && past > 0) return await revived(world, row, current)
  const meta = itemBaseMeta(row.vault, row.id, { ...baseOf(past < 0 ? base : current), rev: current.rev })
  return await world.exclusive(() => Promise.resolve({ change: { meta }, answer: 'again' }))
}
interface Leaving {
  row: ItemRow
  rev: number
  isLast: boolean
}
async function pushedMove(world: Exchange, { row: from, rev, isLast }: Leaving, to: ItemRow): Promise<Sent> {
  const write = await asking(world, to)
  const answer = await world.api.moveItem(from.vault, from.id, { ...write, to: to.vault, rev })
  if (answer.ok) {
    await settledTombstone(world, from, rev + 1)
    return await settledItem(world, to, answer.value)
  }
  if (answer.error === ROTATED || answer.status === 404) return 'again'
  if (answer.error === NOT_YOUR_ROLE) {
    if (!isLast) return await itemGivenBack(world, from, to)
    world.gone.add(refOf(from))
    return 'again'
  }
  if (answer.error === TAKEN) return await itemGivenBack(world, from, to)
  return await metItem(world, to, from, answer)
}
function both(a: Sent, b: Sent): Sent {
  if (a === 'again' || b === 'again') return 'again'
  return a === 'stuck' || b === 'stuck' ? 'stuck' : 'sent'
}
async function pushedItems(world: Exchange, closing: ReadonlySet<string>): Promise<Sent> {
  for (const row of await world.rows.items()) {
    const asked = row.pending && row.deleted ? await itemAskedOf(world.rows, row) : null
    if (asked?.rev === 0) await answered(world, row, asked)
  }
  const all = (await world.rows.items()).filter((one) => one.deleted || !closing.has(one.vault))
  const places = new Map<string, number>()
  for (const { id, deleted } of all) if (!deleted) places.set(id, (places.get(id) ?? 0) + 1)
  const waiting = all.filter((one) => one.pending)
  const held = new Set<ItemRow>()
  const left = new Map<string, Leaving>()
  for (const row of waiting) {
    const base = await accountHolds(world, row)
    if (!base) continue
    held.add(row)
    if (row.deleted) left.set(row.id, { row, rev: base.rev, isLast: closing.has(row.vault) })
  }
  const puts: ItemRow[] = []
  const moved = new Set<ItemRow>()
  let sent: Sent = 'sent'
  for (const row of waiting.filter((one) => !one.deleted)) {
    const from = held.has(row) ? undefined : left.get(row.id)
    if (from && !moved.has(from.row)) {
      moved.add(from.row)
      sent = both(sent, await pushedMove(world, from, row))
    } else if (held.has(row) || places.get(row.id) === 1) puts.push(row)
    else sent = both(sent, 'stuck')
  }
  for (const row of waiting) {
    if (row.deleted && !moved.has(row) && !closing.has(row.vault)) sent = both(sent, await pushedTombstone(world, row))
  }
  for (const row of puts) sent = both(sent, await pushedItem(world, row))
  return sent
}
async function isLeftFrom(world: Exchange, vault: string): Promise<boolean> {
  const waiting = (await world.rows.items()).filter((one) => one.pending)
  const moved = new Set(waiting.filter((one) => !one.deleted && one.vault !== vault).map((one) => one.id))
  const left = waiting.filter((one) => one.deleted && one.vault === vault && moved.has(one.id))
  for (const one of left) if (await accountHolds(world, one)) return true
  return false
}
export async function pushed(world: Exchange): Promise<Pushed> {
  const keyring = await pushedKeyring(world)
  if (keyring !== 'sent') return keyring
  const vaults = await world.rows.vaults()
  const closing = vaults.filter((one) => one.deleted)
  let all: Sent = 'sent'
  for (const row of vaults) if (row.pending && !row.deleted) all = both(all, await pushedVault(world, row))
  all = both(all, await pushedItems(world, new Set(closing.map((one) => one.id))))
  for (const row of closing) {
    if (row.pending) all = both(all, (await isLeftFrom(world, row.id)) ? 'stuck' : await pushedVaultGone(world, row))
  }
  if (world.files) all = both(all, await (await import('./file-sync')).pushedFiles(world))
  return all
}
