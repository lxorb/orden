import { type OpenedItem, sealItem } from '@orden/pass/keys'
import type { Envelope } from '@orden/pass/types'
import { attachmentsUnder } from './item-keys'
import { refOf, type Change, type Done, type ItemRef, type ItemRow } from './local'
import { mergedEnvelope, same } from './merge'
import { keptAsOwn } from './own-vault'
import type { Held, HeldItem, HeldVault } from './rows'
import { envelopeOf, heldVault, historyUnder, holdsAll, nextRevOf, openedRow } from './rows'
import { pendingRow, replacedIn, tombstoneOf, versionsOf } from './rows'
import { isOwn } from './share-rules'
import type { Exchange } from './sync-world'
import { itemBaseOf, type ItemBase } from './synced'

export type Side = Pick<OpenedItem, 'envelope' | 'itemKey'> & Pick<ItemRow, 'at' | 'body'>
export async function accountHolds({ rows, gone }: Exchange, ref: ItemRef): Promise<ItemBase | null> {
  const base = await itemBaseOf(rows, ref.vault, ref.id)
  return base?.body && !gone.has(refOf(ref)) ? base : null
}
export async function mergedRow(
  { key, row: { id: vault, keyVersion } }: HeldVault,
  id: string,
  rev: number,
  merged: Envelope,
  [under, other]: readonly [under: Side, other: Side],
): Promise<ItemRow> {
  const envelope = await attachmentsUnder(merged, id, other.itemKey, under.itemKey)
  const at = { keyVersion, rev: nextRevOf(rev, under.body, other.body) }
  const sealed = await sealItem(key, vault, id, envelope, at, under.itemKey)
  return pendingRow({ vault, id }, { rev, keyVersion, at: Math.max(under.at, other.at) }, sealed)
}
function sideOf({ key, row, item }: HeldItem): Side {
  return { envelope: envelopeOf(item), itemKey: key, at: row.at, body: row.body }
}
export type FilesAt = ReadonlyMap<string, ReadonlySet<string>>
async function met(
  world: Exchange,
  held: Held,
  into: HeldItem,
  from: HeldItem,
  filesAt: FilesAt,
): Promise<Change | ItemRef | null> {
  const { rows } = world
  const unsent = from.row.pending
  if (unsent ? await accountHolds(world, from.row) : into.row.pending) return null
  const box = heldVault(held, into.row.vault)
  const old = heldVault(held, from.row.vault)
  const mine = sideOf(into)
  const theirs = sideOf(from)
  const gone = tombstoneOf(from.row, Date.now())
  if (unsent && !isOwn(box.vault)) {
    const kept = holdsAll(mine.envelope, theirs.envelope) ? {} : await keptAsOwn(world, held, from.row, theirs)
    return { ...kept, items: [...(kept.items ?? []), gone] }
  }
  if (!unsent) {
    if (!isOwn(box.vault) || !isOwn(old.vault)) return null
    const files = [...mine.envelope.attachments, ...theirs.envelope.attachments]
    const kept = filesAt.get(refOf(into.row))
    if (files.length && !kept) return { vault: into.row.vault, id: into.row.id }
    if (!files.every((one) => kept?.has(one.id))) return null
  }
  const base = unsent ? await itemBaseOf(rows, from.row.vault, from.row.id) : null
  const was = base && (await openedRow(old.key, { ...from.row, ...base }))
  const here = { ...theirs.envelope, folder: mine.envelope.folder }
  const { envelope, lost } = mergedEnvelope(was?.envelope ?? null, mine.envelope, here)
  const isWhole = same(envelope, mine.envelope)
  const ends = isWhole || unsent
  const kept = ends ? await historyUnder(rows, old.key, from.row, into.key) : []
  kept.push(...replacedIn(envelope, mine))
  if (lost === 'theirs' && ends) kept.push(theirs)
  const merged = isWhole ? [] : [await mergedRow(box, into.row.id, into.row.rev + 1, envelope, [mine, theirs])]
  return {
    items: [...merged, ...(ends ? [gone] : [])],
    versions: await versionsOf(rows, box.key, into.row, kept),
    dropVersions: ends ? [from.row] : [],
  }
}
export async function onePlace(
  world: Exchange,
  held: Held | null,
  filesAt: FilesAt = new Map(),
): Promise<Done<'met' | 'apart' | ItemRef>> {
  for (const one of held?.places.values() ?? []) {
    const shown = held?.items.get(one.row.id)
    if (!held || !shown || shown === one) continue
    const pairs: [HeldItem, HeldItem][] = [
      [shown, one],
      [one, shown],
    ]
    for (const [into, from] of shown.row.pending && !one.row.pending ? pairs.reverse() : pairs) {
      const change = await met(world, held, into, from, filesAt)
      if (change && 'vault' in change) return { answer: change }
      if (change) return { change, answer: 'met' }
    }
  }
  return { answer: 'apart' }
}
