import { newKey, WrongSecret } from '@orden/pass/crypto'
import { openFile, partsOf, sealFile, sealFileKey } from '@orden/pass/files'
import type { Attachment } from '@orden/pass/types'
import { fileApi, FileRefused, type FileApi } from './file-api'
import { readFileParts, writeFileParts, type FilePartRow } from './local'
import { newId } from './rows'

export interface Picked {
  id: string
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
interface Owner {
  id: string
  itemKey: Uint8Array<ArrayBuffer>
}
interface SealedAttachment {
  attachment: Attachment
  files: FilePartRow[]
}
export async function sealedAttachment({ id: item, itemKey }: Owner, picked: Picked): Promise<SealedAttachment> {
  const { id } = picked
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
  }
}
const inOrder = (rows: FilePartRow[]) => rows.sort((a, b) => a.part - b.part).map((one) => one.bytes)
function ifUnreadable(error: unknown): null {
  if (error instanceof WrongSecret) return null
  throw error
}
export async function copiedAttachment(
  one: Attachment,
  parts: FilePartRow[],
  from: Owner,
  to: Owner,
): Promise<SealedAttachment> {
  const id = newId()
  const bytes = await openFile(from.itemKey, from.id, one.id, one.key, inOrder(parts), one.size).catch(ifUnreadable)
  if (bytes) return await sealedAttachment(to, { id, name: one.name, type: one.type, bytes })
  return { attachment: { ...one, id, key: await sealFileKey(to.itemKey, to.id, id, newKey()) }, files: [] }
}
async function fetchedParts(
  remote: FileApi,
  id: string,
  [vault = '', ...others]: readonly string[],
  attachment: Attachment,
): Promise<FilePartRow[]> {
  const parts = partsOf(attachment.size)
  const rows: FilePartRow[] = []
  try {
    for (let part = 0; part < parts; part++) {
      const bytes = await remote.get(vault, id, attachment.id, part)
      rows.push({ item: id, file: attachment.id, part, parts, bytes })
    }
  } catch (error) {
    if (others.length && error instanceof FileRefused && error.status === 404) {
      return await fetchedParts(remote, id, others, attachment)
    }
    throw error
  }
  await writeFileParts(rows)
  return rows
}
export async function openedAttachment(
  { id, itemKey }: Owner,
  vaults: readonly string[],
  attachment: Attachment,
  remote: () => Promise<FileApi | null> = accountFiles,
): Promise<Uint8Array<ArrayBuffer>> {
  let rows = await readFileParts(id, attachment.id)
  if (rows.length !== partsOf(attachment.size)) {
    const api = await remote()
    if (!api) throw new NotHere()
    rows = await fetchedParts(api, id, vaults, attachment)
  }
  return await openFile(itemKey, id, attachment.id, attachment.key, inOrder(rows), attachment.size)
}
