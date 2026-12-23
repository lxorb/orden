import { open, seal } from '@orden/pass/crypto'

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
