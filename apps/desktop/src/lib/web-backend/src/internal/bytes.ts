import { invoke } from '../../../crate/src/api'
import { asRead, joinPath } from '../../../platform/src/api'
import { MOST_NOTE_BYTES, readsAsText } from '../web/commands'
import type { InternalBytes, Piece } from './folder'

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
function isWords(bytes: Uint8Array): boolean {
  try {
    strict.decode(bytes)
    return bytes.byteLength <= MOST_NOTE_BYTES
  } catch {
    return false
  }
}
export async function fromDisk(path: string): Promise<Uint8Array> {
  const bytes = new Uint8Array(await invoke<ArrayBuffer>('read_file', { path }))
  if (!readsAsText(path) || !isWords(bytes)) return bytes
  const filed = strict.decode(bytes)
  const read = asRead(path, filed)
  return read === filed ? bytes : new TextEncoder().encode(read)
}
export function folderBytes(folder: string): InternalBytes {
  const at = (key: string) => joinPath(folder, `.entries/${key}`)
  const slot = (one: 0 | 1) => joinPath(folder, `.index.${String(one)}.json`)
  const gone = (path: string) => async (error: unknown) => {
    if (await invoke<boolean>('file_there', { path }).catch(() => true)) throw error
    return null
  }
  const bytesAt = (path: string, piece?: Piece) =>
    invoke<ArrayBuffer>('read_file', { path, ...piece }).then((bytes) => new Uint8Array(bytes), gone(path))
  return {
    readText: (key) =>
      invoke<string>('read_note', { path: at(key) }).catch(async (error: unknown) => {
        const bytes = await bytesAt(at(key))
        if (bytes && isWords(bytes)) throw error
        return null
      }),
    writeText: (key, text) => invoke<undefined>('write_note', { path: at(key), content: text }),
    read: (key, piece) => bytesAt(at(key), piece),
    write: (key, bytes) => invoke<undefined>('write_bytes', { path: at(key), bytes }),
    remove: (key) => invoke<undefined>('delete_note', { path: at(key) }),
    slot: (one) => bytesAt(slot(one)),
    async writeSlot(one, text) {
      await invoke('delete_note', { path: slot(one) }).catch(() => undefined)
      await invoke('write_note', { path: slot(one), content: text })
    },
    where: at,
  }
}
