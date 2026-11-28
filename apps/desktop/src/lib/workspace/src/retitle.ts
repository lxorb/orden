import type { FileActions } from '../../file-undo/src/api'
import {
  extensionOf,
  faultSaid,
  folderOf,
  joinPath,
  nameFault,
  nameOf,
  onDisk,
  samePath,
} from '../../platform/src/api'
import { isFolderNote, renameSteps } from '../../tree/src/api'
import { titleOf } from './title'

export interface Retitles {
  readonly undone: FileActions
  namesBeside(path: string): string[]
  rename(path: string, name: string): Promise<void>
}
export async function retitle(ws: Retitles, path: string, typed: string): Promise<string | null> {
  const wanted = typed.trim()
  if (wanted === titleOf(path)) return null
  if (!wanted) return 'A note needs a name'
  const extension = extensionOf(nameOf(path), false)
  const steps = isFolderNote(path) ? renameSteps(path, wanted + extension) : [{ path, name: wanted + extension }]
  for (const step of steps) {
    const current = nameOf(step.path)
    const note = samePath(step.path, path)
    const typed = note ? wanted : step.name
    const fault = nameFault({ typed, extension: note ? extension : '', taken: ws.namesBeside(step.path), current })
    if (fault) return faultSaid(fault)
    const there = joinPath(folderOf(step.path), step.name)
    if (!samePath(there, step.path) && (await onDisk(there))) return faultSaid('taken')
  }
  await ws.undone.batch(async () => {
    for (const step of steps) await ws.rename(step.path, step.name)
  })
  return null
}
