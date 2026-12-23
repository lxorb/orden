import { basesOn } from '../../gates/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { asked, joinPath } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { writeNewNote } from '../../file-writes/src/api'
import { openBaseFile } from './open'
import { homeOf } from './templates'

function baseFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return `${cleaned || 'View'}.base`
}
export function copiesToBase(home: string | null): boolean {
  const root = homeOf(home)?.root
  return basesOn() && root !== undefined && canWriteAt(root)
}
export async function copyToBase(yaml: string, name: string, home: string | null): Promise<void> {
  const root = homeOf(home)?.root
  if (root === undefined || !basesOn()) return
  const path = await asked(async () =>
    writeNewNote(joinPath(root, await workspace.freeNameOnDisk(root, baseFileName(name))), yaml),
  )
  if (path === null) return
  await workspace.loadTree()
  await workspace.fileCame(path, 'file', null)
  openBaseFile(path)
}
