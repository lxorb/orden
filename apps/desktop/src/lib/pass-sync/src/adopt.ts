import type { Opened } from '@orden/pass/keys'
import type { Folder } from '@orden/pass/types'
import type { KeyringRow as AccountKeyring } from '@orden/pass/wire'
import type { Change } from './local'
import { envelopeOf, heldWith, isAllHeld, nothingHeld, rowsOn, sealPuts, tombstoneOf, type Held } from './rows'
import { accountKeyringMeta, cursorMeta, keyringBaseMeta, type DeviceRows } from './synced'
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
  const puts = [...held.items.values()].map(({ item }) => ({
    vault: vault.id,
    id: item.id,
    envelope: envelopeOf(item),
  }))
  const { change } = await sealPuts(rows, { ...held, vaults: new Map([...held.vaults, ...vaults]) }, puts)
  return { ...change, vaults: [vault], items: change.items.filter((row) => !row.deleted) }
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
  if (!isAllHeld(held, before)) {
    throw new Error('pass: something on this device could not be opened, so nothing was changed')
  }
  const { vaults = [], items = [], ...change } = await carried(rows, held, opened, name)
  return {
    ...change,
    keyring: { keyring, rev, pending: false },
    vaults: [...before.vaults.map((row) => ({ ...row, pending: false, deleted: true })), ...vaults],
    items: [
      ...before.items.map((row) => ({ ...(row.deleted ? row : tombstoneOf(row, at)), pending: false })),
      ...items,
    ],
    meta: [keyringBaseMeta(rev), accountKeyringMeta(null), cursorMeta(null)],
  }
}
