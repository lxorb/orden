import { fileHash, quietly, readDisk } from '../../platform/src/api'
import type { Times } from './sources'

const SAME_TIME = 2000
export async function verified(path: string, wrote: string, times?: Times): Promise<string | null> {
  const hash = await fileHash(path).catch(quietly)
  if (hash === undefined) return 'Could not be read back after it was written.'
  if (hash !== wrote) return 'What was written differs from the source.'
  if (!times) return null
  const read = await readDisk('file_stamp', { path })
  const lost = read.kind === 'there' && Math.abs(read.value.modified - times.modified) > SAME_TIME
  return lost ? 'Lost the date it was last changed.' : null
}
