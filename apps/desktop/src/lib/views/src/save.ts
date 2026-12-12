import { basesOn } from '../../gates/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { joinPath } from '../../platform/src/api'
import { asked, workspace } from '../../workspace/src/api'
import { writeNewNote } from '../../file-writes/src/api'
import { openBaseFile } from './open'

function baseFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return `${cleaned || 'View'}.base`
}
export function copiesToBase(): boolean {
  const root = workspace.activeSpace?.root
  return basesOn() && root !== undefined && canWriteAt(root)
}
export async function copyToBase(yaml: string, name: string): Promise<string | null> {
  const root = workspace.activeSpace?.root
  if (root === undefined || !basesOn()) return null
  const path = await asked(async () =>
    writeNewNote(joinPath(root, await workspace.freeNameOnDisk(root, baseFileName(name))), yaml),
  )
  if (path === null) return null
  await workspace.loadTree()
  await workspace.fileCame(path, 'file')
  openBaseFile(path)
  return path
}
