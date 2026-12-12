import { sha256, invokeArriving } from '../../platform/src/api'
import { type HoldCheck, spend } from '@orden/sync-core'
import type { Mirror } from './mirror'

export async function mirrorHolds(mirror: Mirror, relative: string, path: string, how: HoldCheck): Promise<boolean> {
  const note = mirror.notes[relative]
  if (note) {
    if (mirror.offered[relative] !== undefined) return false
    const words = await invokeArriving<string>('read_note', { path }).catch(() => null)
    if (words === null || !spend(how, words.length)) return false
    return sameWords(words, note.hash)
  }
  const file = mirror.files[relative]
  if (!file) return false
  if (how.modified !== undefined && how.modified === file.modified) return true
  if (how.budget) return false
  const bytes = await invokeArriving<ArrayBuffer>('read_file', { path }).catch(() => null)
  return bytes !== null && (await sha256(bytes)) === file.hash
}
async function sameWords(words: string, hash: string): Promise<boolean> {
  if (!hash) return false
  if ((await sha256(words)) === hash) return true
  return words.includes('\r') && (await sha256(words.replace(/\r\n/gu, '\n'))) === hash
}
