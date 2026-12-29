import type { Imported, Skipped } from '@orden/pass/import/types'
import type { Envelope, Folder, Item } from '@orden/pass/types'
import { ITEM_TOO_LONG } from '@orden/pass/wire'
import { type Picked, sealedAttachment } from './attachments'
import { deviceRows } from './device-rows'
import { forgottenAttachment, forgottenUploads, queuedUpload, unsentFiles } from './file-queue'
import { isTooLong } from './limits'
import { KEPT_AFTER_DELETE, readItems, refOf, type Change, type Done, type VaultRow } from './local'
import {
  editableItems,
  envelopeOf,
  heldItem,
  heldVault,
  heldWith,
  importedPuts,
  keptUnder,
  newId,
  openVersions,
  openedVersions,
  sealPuts,
  type Held,
  type Put,
} from './rows'
import { mayEdit, mayManage } from './share-rules'
import { changedVaultRow, newVaultRow, ownVaultRow } from './vault-made'

type Which = (item: Item) => boolean
type Make = (now: Item) => Partial<Envelope>
async function putOne(held: Held, put: Put): Promise<Done<Item>> {
  const { change, made } = await sealPuts(deviceRows, held, [put])
  const [answer] = made
  if (!answer) throw new Error('pass: the item was not written')
  return { change, answer }
}
export async function putNew(held: Held, vault: string | null, put: Omit<Put, 'vault'>): Promise<Done<Item>> {
  if (vault !== null) return await putOne(held, { ...put, vault })
  const made = await ownVaultRow(held)
  const { change, answer } = await putOne(await heldWith(held, { vaults: [made] }), { ...put, vault: made.id })
  return { change: { ...change, vaults: [made] }, answer }
}
export async function changedItem(held: Held, id: string, make: Make): Promise<Done<Item>> {
  const { item } = heldItem(held, id)
  const envelope = { ...envelopeOf(item), ...make(item), modified: Date.now() }
  return await putOne(held, { vault: item.vault, id, envelope })
}
export async function changedItems(
  held: Held,
  ids: readonly string[],
  next: (now: Envelope) => Partial<Envelope> | null,
): Promise<Done<Item[]>> {
  const puts = editableItems(held).flatMap(({ item }) => {
    const changed = ids.includes(item.id) ? next(item) : null
    return changed ? [{ vault: item.vault, id: item.id, envelope: { ...envelopeOf(item), ...changed } }] : []
  })
  const { change, made } = await sealPuts(deviceRows, held, puts)
  return { change, answer: made }
}
export async function movedItems(held: Held, which: Which, vault: string, folder: string | null): Promise<Change> {
  heldVault(held, vault, mayEdit)
  const puts = editableItems(held).flatMap(({ item }) => {
    if (!which(item) || (item.vault === vault && item.folder === folder)) return []
    return [{ vault, id: item.id, envelope: { ...envelopeOf(item), folder } }]
  })
  const free = puts.filter((one) => heldItem(held, one.id).item.vault === vault || !held.places.has(refOf(one)))
  return (await sealPuts(deviceRows, held, free.length ? free : puts)).change
}
export async function attached(held: Held, id: string, picked: Picked): Promise<Done<Item>> {
  const { key: itemKey, item } = heldItem(held, id)
  if (item.attachments.some((one) => one.id === picked.id)) return { change: {}, answer: item }
  const { attachment, files } = await sealedAttachment({ id, itemKey }, picked)
  const { change, answer } = await changedItem(held, id, (now) => ({ attachments: [...now.attachments, attachment] }))
  const meta = [await queuedUpload(deviceRows, id, attachment.id, files.length)]
  return { change: { ...change, files, meta }, answer }
}
export async function detached(held: Held, id: string, file: string): Promise<Done<Item>> {
  const { change, answer } = await changedItem(held, id, ({ attachments }) => ({
    attachments: attachments.filter((one) => one.id !== file),
  }))
  return { change: { ...change, ...(await forgottenAttachment(deviceRows, answer.vault, id, file)) }, answer }
}
export async function historyOf(held: Held, id: string): Promise<Item[]> {
  return await openVersions(deviceRows, heldVault(held, heldItem(held, id).item.vault), id)
}
export async function versionBack(held: Held, id: string, rev: number): Promise<Done<Item>> {
  const { key: itemKey, row } = heldItem(held, id)
  const history = await openedVersions(deviceRows, heldVault(held, row.vault).key, row)
  const found = history.find((one) => one.row.rev === rev)
  if (!found) throw new Error('pass: no such version')
  const { envelope: version } = await keptUnder(id, found, itemKey)
  const unsent = await unsentFiles(deviceRows, id)
  return await changedItem(held, id, ({ attachments }) => {
    const isBack = (file: string) => unsent.has(file) && !attachments.some((one) => one.id === file)
    const back = version.attachments.filter((one) => isBack(one.id))
    return { content: version.content, attachments: [...attachments, ...back] }
  })
}
export async function historyCleared(held: Held, id: string): Promise<Change> {
  const { row } = heldItem(held, id)
  const unsent = [...(await unsentFiles(deviceRows, id))]
  const places = [...held.places.values()].filter((one) => one.row.id === id)
  const listed = new Set(places.flatMap(({ item }) => item.attachments.map((one) => one.id)))
  const unlisted = unsent.filter((file) => !listed.has(file))
  return { dropVersions: [row], ...(await forgottenUploads(deviceRows, id, unlisted)) }
}
export async function deletedItems(held: Held): Promise<Item[]> {
  const after = Date.now() - KEPT_AFTER_DELETE
  const found: Item[] = []
  const rows = await readItems()
  const living = new Set(rows.flatMap((one) => (one.deleted ? [] : [one.id])))
  for (const row of rows) {
    const box = held.vaults.get(row.vault)
    if (!box || !row.deleted || row.pending || row.at < after || living.has(row.id)) continue
    const [last] = await openVersions(deviceRows, box, row.id)
    if (last) found.push(last)
  }
  return found
}
export async function deletedBack(held: Held, item: Item, vault: string | null): Promise<Done<Item>> {
  const envelope = { ...envelopeOf(item), attachments: [], trashed: null, modified: Date.now() }
  const { change, answer } = await putNew(held, vault, { id: newId(), envelope, fresh: true })
  return { change: { ...change, dropVersions: [{ vault: item.vault, id: item.id }] }, answer }
}
export interface Brought {
  added: number
  skipped: Skipped[]
}
export async function importedItems(held: Held, imported: Imported, into: string): Promise<Done<Brought>> {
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
  const long = new Set(change.items.filter(isTooLong).map((row) => row.id))
  const items = change.items.filter((row) => !long.has(row.id))
  const left = puts.filter((put) => long.has(put.id))
  const skipped = left.map(({ envelope }) => ({ reason: ITEM_TOO_LONG, title: envelope.content.title }))
  const answer = { added: items.length, skipped: [...imported.skipped, ...skipped] }
  return { change: { ...change, items, vaults }, answer }
}
