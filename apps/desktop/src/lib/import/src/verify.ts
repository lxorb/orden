import { fileHash, quietly, readDisk, sha256 } from '../../platform/src/api'
import type { Planned } from './plan'

const SAME_TIME = 2000
export async function hashesOf(file: Planned): Promise<string[]> {
  if (file.kind === 'file') return [await sha256(await file.bytes())]
  const lifted = (await import('@orden/scan/own-keys')).ownKeysTaken(file.text)
  return Promise.all([file.text, ...(lifted ? [lifted.text] : [])].map(sha256))
}
export async function verified(file: Planned, path: string, wrote: readonly string[]): Promise<string | null> {
  if (file.kind === 'file' && file.pages) return null
  const hash = await fileHash(path).catch(quietly)
  if (hash === undefined) return 'Could not be read back after it was written.'
  if (!wrote.includes(hash)) return 'What was written differs from the source.'
  if (!file.times) return null
  const read = await readDisk('file_stamp', { path })
  const lost = read.kind === 'there' && Math.abs(read.value.modified - file.times.modified) > SAME_TIME
  return lost ? 'Lost the date it was last changed.' : null
}
