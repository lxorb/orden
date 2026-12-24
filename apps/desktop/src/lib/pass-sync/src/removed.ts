import { forgottenItemFiles } from './file-queue'
import type { Change, ItemRow } from './local'
import { endedIds, heldVault, tombstoneOf, type Held, type HeldItem } from './rows'
import { itemBaseOf, type DeviceRows } from './synced'

export async function removedItems(rows: DeviceRows, held: Held, gone: readonly HeldItem[]): Promise<Change> {
  const at = Date.now()
  const were = gone.map((one) => one.row)
  const files = await forgottenItemFiles(rows, endedIds(held, were))
  return { items: were.map((row) => tombstoneOf(row, at)), dropVersions: were, ...files }
}
export async function removedVault(rows: DeviceRows, held: Held, id: string): Promise<Change> {
  const { row } = heldVault(held, id)
  if (held.vaults.size <= 1) throw new Error('pass: the last vault cannot be deleted')
  const inside = [...held.items.values()].filter((one) => one.row.vault === id)
  const change = await removedItems(rows, held, inside)
  return { ...change, vaults: [{ ...row, rev: row.rev + 1, pending: true, deleted: true }] }
}
export async function itemsBack(rows: DeviceRows, vault: string): Promise<ItemRow[]> {
  const all = await rows.items()
  const back: ItemRow[] = []
  for (const one of all) {
    if (one.vault !== vault || !one.pending || !one.deleted) continue
    if (all.some((other) => other.id === one.id && !other.deleted)) continue
    const base = await itemBaseOf(rows, vault, one.id)
    back.push(base?.body ? { ...one, ...base, deleted: false, pending: false } : { ...one, pending: false })
  }
  return back
}
