import type { SignIn } from '../../accounts/src/api'
import { fileApi, FileRefused, type FileApi } from './file-api'
import { refusedWaiting, settledWaiting, waitingFiles, type FileWaiting } from './file-queue'
import { readFileParts, type FilePartRow } from './local'
import type { SyncWorld } from './sync-world'

export interface WorldFiles {
  api: FileApi
  parts(item: string, file: string): Promise<FilePartRow[]>
}
export type FilesSent = 'sent' | 'again' | 'stuck'
export function worldFiles(base: string, me: SignIn): WorldFiles {
  return { api: fileApi(base, me), parts: readFileParts }
}
const LATER = new Set([404, 409])
const NEVER = new Set([400, 403, 413])
async function sentOne(world: SyncWorld, files: WorldFiles, one: FileWaiting): Promise<void> {
  if (one.gone !== null) {
    await files.api.remove(one.gone, one.item, one.file)
    return
  }
  const row = (await world.rows.items()).find((it) => it.id === one.item && !it.deleted)
  if (!row) return
  const parts = (await files.parts(one.item, one.file)).sort((a, b) => a.part - b.part)
  if (parts.length !== one.parts) throw new FileRefused(400, 'not a file', true)
  for (const part of parts) {
    await files.api.put(row.vault, one.item, one.file, part.part, part.parts, part.bytes)
  }
}
async function settled(world: SyncWorld, one: FileWaiting, refused?: string): Promise<void> {
  await world.exclusive(async () => {
    const waiting = refused === undefined ? settledWaiting(world.rows, one) : refusedWaiting(world.rows, one, refused)
    return { change: { meta: [await waiting] }, answer: undefined }
  })
}
export async function pushedFiles(world: SyncWorld): Promise<FilesSent> {
  const files = await world.files?.()
  if (!files) return 'sent'
  let all: FilesSent = 'sent'
  for (const one of await waitingFiles(world.rows)) {
    if (one.refused !== undefined) continue
    try {
      await sentOne(world, files, one)
      await settled(world, one)
    } catch (error) {
      if (error instanceof TypeError) all = 'stuck'
      else if (!(error instanceof FileRefused)) throw error
      else if (error.told && NEVER.has(error.status)) {
        await settled(world, one, one.gone === null ? error.message : undefined)
      } else all = LATER.has(error.status) && all === 'sent' ? 'again' : 'stuck'
    }
  }
  return all
}
