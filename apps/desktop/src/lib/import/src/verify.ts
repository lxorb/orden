import { invoke, readDisk } from '../../platform/src/api'
import type { Planned } from './plan'

const encoder = new TextEncoder()
const SAME_TIME = 2000
export const PIECE = 32 * 1024 * 1024
const sameBytes = (one: Uint8Array, two: Uint8Array) =>
  one.length === two.length && one.every((byte, at) => byte === two[at])
async function holds(path: string, wanted: Uint8Array): Promise<boolean> {
  for (let start = 0; ; start += PIECE) {
    const read = await invoke<ArrayBuffer | number[]>('read_file', { path, start, most: PIECE })
    const piece = new Uint8Array(read)
    if (!sameBytes(wanted.subarray(start, start + PIECE), piece)) return false
    if (piece.length < PIECE) return true
  }
}
export async function sameAs(file: Planned, path: string): Promise<boolean | null> {
  try {
    if (file.kind === 'file') return await holds(path, file.bytes)
    if (await holds(path, encoder.encode(file.text))) return true
    const lifted = (await import('@orden/scan/own-keys')).ownKeysTaken(file.text)
    return lifted !== null && (await holds(path, encoder.encode(lifted.text)))
  } catch {
    return null
  }
}
export async function verified(file: Planned, path: string): Promise<string | null> {
  if (file.kind === 'file' && file.pages) return null
  const same = await sameAs(file, path)
  if (same === null) return 'Could not be read back after it was written.'
  if (!same) return 'What was written differs from the source.'
  if (!file.times) return null
  const read = await readDisk('file_stamp', { path })
  const lost = read.kind === 'there' && Math.abs(read.value.modified - file.times.modified) > SAME_TIME
  return lost ? 'Lost the date it was last changed.' : null
}
