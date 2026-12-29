import type { Opened } from '@orden/pass/keys'
import type { Folder } from '@orden/pass/types'
import type { KeyringRow as AccountKeyring } from '@orden/pass/wire'
import type { Change, Meta } from './local'
import { envelopeOf, heldWith, nothingHeld, openedVersions, rowsOn, sealPuts, tombstoneOf, type Held } from './rows'
import { accountKeyringMeta, cursorMeta, type DeviceRows } from './synced'
import { newVaultRow } from './vault-made'

function foldersOf({ vaults }: Held): Folder[] {
  const seen = new Map<string, Folder>()
  for (const { vault } of vaults.values()) for (const one of vault.folders) seen.set(one.id, one)
  return [...seen.values()]
}
async function carried(rows: DeviceRows, held: Held, opened: Opened, name: string): Promise<Change> {
  if (!held.items.size) return {}
  const vault = await newVaultRow(opened, { name, color: 'purple', icon: 'home', folders: foldersOf(held) })
  const { vaults } = await heldWith(nothingHeld(opened), { vaults: [vault] })
  const ids = [...held.items.keys()]
  const puts = await Promise.all(
    [...held.items.values()].map(async ({ item }) => ({
      vault: vault.id,
      id: item.id,
      envelope: envelopeOf(item),
      history: (await openedVersions(rows, held, item.id)).reverse(),
    })),
  )
  const { change } = await sealPuts(rows, { ...held, vaults: new Map([...held.vaults, ...vaults]) }, puts)
  return { ...change, vaults: [vault], items: change.items.filter((row) => !row.deleted), dropVersions: ids }
}
export async function adoptedChange(
  rows: DeviceRows,
  held: Held,
  { keyring, rev }: AccountKeyring,
  opened: Opened,
  name: string,
): Promise<Change> {
  const at = Date.now()
  const before = await rowsOn(rows)
  const leftItems = before.items.filter((row) => !row.deleted && held.items.get(row.id)?.row.vault !== row.vault)
  const leftVaults = new Set(leftItems.map((row) => row.vault))
  for (const row of before.vaults) if (!row.deleted && !held.vaults.has(row.id)) leftVaults.add(row.id)
  const { vaults = [], items = [], ...change } = await carried(rows, held, opened, name)
  const left: Meta[] = leftVaults.size ? [[`left:${held.opened.pair.pub}`, await rows.keyring()]] : []
  return {
    ...change,
    keyring: { keyring, rev, pending: false },
    device: null,
    vaults: [
      ...before.vaults.map((row) => ({ ...row, pending: false, deleted: row.deleted || !leftVaults.has(row.id) })),
      ...vaults,
    ],
    items: [
      ...before.items.map((row) => ({
        ...(row.deleted || leftItems.includes(row) ? row : tombstoneOf(row, at)),
        pending: false,
      })),
      ...items,
    ],
    meta: [...left, accountKeyringMeta(null), cursorMeta(null)],
  }
}
