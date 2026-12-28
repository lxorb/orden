import { newKey } from '@orden/pass/crypto'
import { blank, newEnvelope } from '@orden/pass/envelope'
import type { OpenedItem } from '@orden/pass/keys'
import type { Attachment, Envelope } from '@orden/pass/types'
import { copiedAttachment } from './attachments'
import { forgottenItemFiles, unsentFiles, waitingFiles, type FileWaiting } from './file-queue'
import type { Change, ItemRow, VaultRow } from './local'
import { endedIds, heldVault, heldWith, holdsAll, keptUnder, newId, openedRow, openedVersions } from './rows'
import { sealPuts, tombstoneOf, type Held, type Kept, type Put } from './rows'
import { isOwn, vaultForNew } from './share-rules'
import type { SyncWorld } from './sync-world'
import { itemBaseOf, type ItemBase } from './synced'
import { ownVaultRow } from './vault-made'

type World = Pick<SyncWorld, 'rows' | 'files' | 'defaultVault'>
type Written = Pick<OpenedItem, 'envelope' | 'itemKey'> & Pick<Put, 'history'>
type Moved = Pick<Written, 'envelope'> & { row: ItemRow }
interface Copy {
  put: Omit<Put, 'vault'> & Pick<OpenedItem, 'itemKey'>
  files: NonNullable<Change['files']>
  waiting: FileWaiting[]
}
async function ownVault({ defaultVault }: World, held: Held, gone: ReadonlySet<string>): Promise<[string, VaultRow[]]> {
  const own = [...held.vaults.values()].map((one) => one.vault).filter((one) => isOwn(one) && !gone.has(one.id))
  const found = vaultForNew(own, defaultVault?.() ?? null)
  if (found !== null) return [found, []]
  const made = await ownVaultRow(held)
  return [made.id, [made]]
}
async function intoOwnVault(
  world: World,
  held: Held,
  gone: ReadonlySet<string>,
  moved: readonly Moved[],
  copies: readonly Copy[] = [],
): Promise<Change> {
  if (!moved.length && !copies.length) return {}
  const [vault, vaults] = await ownVault(world, held, gone)
  const now = await heldWith(held, { vaults, items: moved.map((one) => one.row) })
  const { change } = await sealPuts(world.rows, now, [
    ...moved.map(({ row, envelope }) => ({ vault, id: row.id, envelope: { ...envelope, folder: null } })),
    ...copies.map(({ put }) => ({ ...put, vault })),
  ])
  const items = change.items.map((one) => (one.deleted ? { ...one, pending: false } : one))
  return { ...change, vaults, items, files: copies.flatMap((one) => one.files) }
}
export async function unsentAmong(
  { rows }: World,
  inside: readonly ItemRow[],
  moved: ReadonlySet<string> = new Set(),
): Promise<ItemRow[]> {
  const uploads = new Set((await waitingFiles(rows)).filter((one) => one.gone === null).map((one) => one.item))
  const unsent: ItemRow[] = []
  for (const one of inside) {
    if (one.deleted) continue
    const isUploading = uploads.has(one.id) && !moved.has(one.id)
    if (one.pending || isUploading || (await rows.versions(one.vault, one.id)).some((it) => it.refused))
      unsent.push(one)
  }
  return unsent
}
async function copyOf(
  world: World,
  item: string,
  { envelope, itemKey, history = [] }: Written,
  files: readonly Attachment[],
): Promise<Copy> {
  const to = { id: newId(), itemKey: newKey() }
  const under = await Promise.all(history.map((one) => keptUnder(item, one, to.itemKey)))
  const copy: Copy = { put: { ...to, envelope, fresh: true, history: under }, files: [], waiting: [] }
  const attachments: Attachment[] = []
  for (const one of files) {
    const parts = (await (await world.files?.())?.parts(item, one.id)) ?? []
    const made = await copiedAttachment(one, parts, { id: item, itemKey }, to)
    attachments.push(made.attachment)
    copy.files.push(...made.files)
    if (made.files.length)
      copy.waiting.push({ item: to.id, file: made.attachment.id, parts: made.files.length, gone: null })
  }
  copy.put.envelope = { ...envelope, folder: null, attachments }
  return copy
}
async function historyOf({ rows }: World, key: Uint8Array<ArrayBuffer>, row: ItemRow): Promise<Kept[]> {
  return (await openedVersions(rows, key, row)).reverse()
}
async function copyUnsent(world: World, item: string, written: Written): Promise<Copy> {
  const uploads = await unsentFiles(world.rows, item)
  const files = written.envelope.attachments.filter((one) => uploads.has(one.id))
  const history = written.history?.filter((one) => !one.refused)
  return await copyOf(world, item, { ...written, history }, files)
}
export async function keptAsOwn(world: World, held: Held, row: ItemRow, written: Written): Promise<Change> {
  const history = await historyOf(world, heldVault(held, row.vault).key, row)
  const copy = await copyUnsent(world, row.id, { ...written, history })
  const change = await intoOwnVault(world, held, new Set(), [], [copy])
  return { ...change, ...(await forgottenItemFiles(world.rows, endedIds(held, [row]), copy.waiting)) }
}
export async function keptAnew(world: World, held: Held, row: ItemRow, written: Written): Promise<Change> {
  const { vault, id } = row
  const history = await historyOf(world, heldVault(held, vault).key, row)
  const { put, files, waiting } = await copyOf(world, id, { ...written, history }, written.envelope.attachments)
  const envelope = { ...put.envelope, folder: written.envelope.folder }
  const { change } = await sealPuts(world.rows, held, [{ ...put, vault, envelope }])
  return {
    items: [...change.items, { ...tombstoneOf(row, Date.now()), pending: false }],
    versions: change.versions,
    dropVersions: [row],
    files,
    ...(await forgottenItemFiles(world.rows, endedIds(held, [row]), waiting)),
  }
}
function filesOnly({ content, attachments }: Envelope): Envelope {
  return { ...newEnvelope({ ...blank('note'), title: content.title }, Date.now()), attachments }
}
async function writtenHere(
  { rows }: World,
  key: Uint8Array<ArrayBuffer>,
  row: ItemRow,
  { envelope, itemKey, history }: Written,
  base: ItemBase | null,
): Promise<Written[]> {
  const theirs = row.pending && base ? await openedRow(key, { ...row, ...base }) : null
  if (row.pending && !(theirs && holdsAll(theirs.envelope, envelope))) return [{ envelope, itemKey, history }]
  const uploads = await unsentFiles(rows, row.id)
  const isWaiting = envelope.attachments.some((one) => uploads.has(one.id))
  return isWaiting ? [{ envelope: filesOnly(envelope), itemKey }] : []
}
export async function keptUnsent(
  world: World,
  held: Held,
  gone: ReadonlySet<string>,
  unsent: readonly ItemRow[],
): Promise<{ change: Change; waiting: FileWaiting[] }> {
  const moved: Moved[] = []
  const copies: Copy[] = []
  const lasting = new Set([...held.places.values()].flatMap(({ row }) => (gone.has(row.vault) ? [] : [row.id])))
  for (const row of unsent) {
    const key = held.vaults.get(row.vault)?.key
    if (!key) continue
    const opened = await openedRow(key, row)
    const base = await itemBaseOf(world.rows, row.vault, row.id)
    if (opened && row.pending && !base && !lasting.has(row.id)) {
      moved.push({ row, envelope: opened.envelope })
      continue
    }
    const history = await historyOf(world, key, row)
    const refused = history.filter((one) => one.refused)
    const written = opened ? await writtenHere(world, key, row, { ...opened, history }, base) : []
    for (const one of [...refused, ...written]) copies.push(await copyUnsent(world, row.id, one))
  }
  const change = await intoOwnVault(world, held, gone, moved, copies)
  return { change, waiting: copies.flatMap((one) => one.waiting) }
}
