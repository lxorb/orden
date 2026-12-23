import { openFile, partsOf, sealFile } from '@orden/pass/files'
import type { Attachment, Item } from '@orden/pass/types'
import { fileApi, type FileApi } from './file-api'
import { queuedUpload, type QueueRows } from './file-queue'
import { readFileParts, writeFileParts, type FilePartRow, type Meta } from './local'
import { newId } from './rows'

export interface Picked {
  name: string
  type: string
  bytes: Uint8Array
}
export class NotHere extends Error {
  constructor() {
    super('pass: this file has not reached this device yet')
    this.name = 'NotHere'
  }
}
export async function accountFiles(): Promise<FileApi | null> {
  const { account, BASE } = await import('../../accounts/src/api')
  return account.me && fileApi(BASE, account.me)
}
export async function sealedAttachment(
  rows: QueueRows,
  itemKey: Uint8Array<ArrayBuffer>,
  item: string,
  picked: Picked,
): Promise<{ attachment: Attachment; files: FilePartRow[]; waiting: Meta }> {
  const id = newId()
  const sealed = await sealFile(itemKey, item, id, picked.bytes)
  const parts = sealed.parts.length
  return {
    attachment: {
      id,
      name: picked.name.trim() || 'file',
      type: picked.type || 'application/octet-stream',
      size: picked.bytes.length,
      key: sealed.key,
    },
    files: sealed.parts.map((bytes, part) => ({ item, file: id, part, parts, bytes })),
    waiting: await queuedUpload(rows, item, id, parts),
  }
}
async function fetchedParts(remote: FileApi, item: Item, attachment: Attachment): Promise<FilePartRow[]> {
  const parts = partsOf(attachment.size)
  const rows: FilePartRow[] = []
  for (let part = 0; part < parts; part++) {
    const bytes = await remote.get(item.vault, item.id, attachment.id, part)
    rows.push({ item: item.id, file: attachment.id, part, parts, bytes })
  }
  await writeFileParts(rows)
  return rows
}
export async function openedAttachment(
  itemKey: Uint8Array<ArrayBuffer>,
  item: Item,
  attachment: Attachment,
  remote: () => Promise<FileApi | null> = accountFiles,
): Promise<Uint8Array<ArrayBuffer>> {
  let rows = await readFileParts(item.id, attachment.id)
  if (rows.length !== partsOf(attachment.size)) {
    const api = await remote()
    if (!api) throw new NotHere()
    rows = await fetchedParts(api, item, attachment)
  }
  const sorted = [...rows].sort((a, b) => a.part - b.part).map((one) => one.bytes)
  return await openFile(itemKey, item.id, attachment.id, attachment.key, sorted, attachment.size)
}
