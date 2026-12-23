import { sha256, invokeArriving, readText } from '../../platform/src/api'
import { type HoldCheck, spend } from '@orden/sync-core'
import { saysHash } from './ancestry'
import type { Mirror } from './mirror'

export async function mirrorHolds(mirror: Mirror, relative: string, path: string, how: HoldCheck): Promise<boolean> {
  const note = mirror.notes[relative]
  if (note) {
    if (mirror.offered[relative] !== undefined) return false
    const words = await readText(path)
    if (words === null || !spend(how, words.length)) return false
    return saysHash(words, note.hash)
  }
  const file = mirror.files[relative]
  if (!file) return false
  if (how.modified !== undefined && how.modified === file.modified) return true
  if (how.budget) return false
  const bytes = await invokeArriving<ArrayBuffer>('read_file', { path }).catch(() => null)
  return bytes !== null && (await sha256(bytes)) === file.hash
}
