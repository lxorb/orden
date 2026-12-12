import type { Entry } from '@orden/contracts'
import { nameFromTitle, shownName, samePath, joinPath } from '../../platform/src/api'
import type { Space } from '../../workspace/src/api'
import { UNTITLED } from '../../documents/src/api'
import { writeNewNote } from '../../file-writes/src/api'
import { writeShortcut } from '@orden/scan/shortcut'

export interface Sites {
  readonly activeSpace: Space | null
  readonly device: { expand(folder: string): void }
  freeNameOnDisk(dir: string, wanted: string): Promise<string>
  showEntry(entry: Entry): void
  freshEntry(path: string, isFolder: boolean): Entry
}
export async function newSite(ws: Sites, dir: string, named?: string, url = ''): Promise<string> {
  const title = named === undefined ? UNTITLED : shownName(named)
  const name = await ws.freeNameOnDisk(dir, `${nameFromTitle(title) ?? UNTITLED}.url`)
  const path = await writeNewNote(joinPath(dir, name), writeShortcut(url, title, new Date()))
  ws.showEntry(ws.freshEntry(path, false))
  if (!samePath(dir, ws.activeSpace?.root)) ws.device.expand(dir)
  return path
}
