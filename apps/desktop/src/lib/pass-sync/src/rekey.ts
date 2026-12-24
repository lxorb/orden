import { newKey, open, seal } from '@orden/pass/crypto'
import { sealItem } from '@orden/pass/keys'
import { attachmentsUnder } from './item-keys'
import { openedRow, type SealedRow } from './rows'

export async function rekeyed(
  from: Uint8Array<ArrayBuffer>,
  to: Uint8Array<ArrayBuffer>,
  vault: string,
  id: string,
  sealed: string,
): Promise<string | null> {
  try {
    return await seal(to, await open(from, sealed, 'item-key', vault, id), 'item-key', vault, id)
  } catch {
    return null
  }
}
export async function renewedItem(
  from: Uint8Array<ArrayBuffer>,
  to: Uint8Array<ArrayBuffer>,
  keyVersion: number,
  row: SealedRow & { rev: number },
): Promise<{ key: string; body: string } | null> {
  const opened = await openedRow(from, row)
  if (!opened) return null
  const itemKey = newKey()
  const envelope = await attachmentsUnder(opened.envelope, row.id, opened.itemKey, itemKey)
  return await sealItem(to, row.vault, row.id, envelope, { keyVersion, rev: opened.rev ?? row.rev }, itemKey)
}
