import type { Bookmark } from '@orden/contracts'
import { folderOf, invoke, nameOf, quietly } from '../../platform/src/api'
import { copyAgain, type Copies } from './copying'
import type { FileAction } from '../../file-undo/src/api'
import { putBack, writesOf } from './undoing'
import { services } from './services'

export interface DoesAgain extends Copies {
  move(from: string, intoFolder: string, how?: 'carries'): Promise<void>
  rename(path: string, name: string): Promise<void>
  remove(path: string, isFolder: boolean): Promise<void>
  redoFileAction(): Promise<void>
  fileCame(path: string, kind: 'file' | 'folder', key?: string, back?: string): Promise<void>
  readonly bookmarks: { put(root: string, list: Bookmark[]): void }
  loadTree(): Promise<void>
  persist(): void
  takesWritesAt(...paths: string[]): Promise<boolean>
}
export async function redoLastFileAction(ws: DoesAgain): Promise<void> {
  const action = ws.undone.next
  if (!action) return
  if (!(await ws.takesWritesAt(...writesOf(action)))) {
    await refused(ws, action)
    return
  }
  try {
    await ws.undone.within(() => ws.undone.batch(() => again(ws, action)))
    ws.undone.giveUp(action)
  } catch {
    await refused(ws, action)
  }
  await ws.loadTree()
  ws.persist()
}
async function refused(ws: DoesAgain, action: FileAction) {
  const { failed } = await import('./notices.svelte')
  failed.tell(
    () => void ws.redoFileAction(),
    true,
    () => ws.undone.giveUp(action),
  )
}
const emptied = (path: string) => invoke('remove_empty_folder', { path }).catch(quietly)
async function again(ws: DoesAgain, action: FileAction): Promise<void> {
  switch (action.kind) {
    case 'move':
      if (action.follows) break
      if (action.carries) (await import('./moving-space')).followsTo(action.to)
      await ws.undone.within(() => ws.move(action.from, folderOf(action.to), action.carries ? 'carries' : undefined))
      if (action.carries) await (await import('./moving-space')).tabsFollow(action.to)
      break
    case 'rename':
      await ws.undone.within(() => ws.rename(action.from, nameOf(action.to)))
      break
    case 'delete':
      if (action.restored) {
        for (const path of action.restored) {
          await ws.undone.within(() => ws.remove(path, false))
          action.restored = action.restored.slice(1)
        }
        for (const path of [...(action.folders ?? [])].reverse()) await emptied(path)
        await emptied(action.path)
        break
      }
      await ws.undone.within(() => ws.remove(action.path, action.folder === true))
      break
    case 'create': {
      if (action.folder) {
        const path = await invoke<string>('fresh_folder', { path: action.path })
        await ws.fileCame(path, 'folder')
        ws.undone.record({ kind: 'create', path, folder: true })
        break
      }
      const path = await putBack({ ...action, kind: 'delete', content: action.content ?? '' })
      await ws.fileCame(path, 'file', undefined, action.back ?? action.trashId)
      ws.undone.record({ kind: 'create', path })
      break
    }
    case 'many':
      for (const step of action.steps) {
        await again(ws, step)
        action.steps = action.steps.slice(1)
      }
      break
    case 'keep': {
      const { moving } = await import('./list-landing.svelte')
      moving(() => ws.bookmarks.put(action.root, action.after))
      ws.undone.record(action)
      break
    }
    case 'copy':
      await copyAgain(ws, action.made)
      break
    case 'archive':
    case 'unarchive':
      await services().archiveAgain(action)
      break
    case 'outside':
      await services().redoOutside(action)
      break
    case 'merge':
    case 'split':
    case 'extract':
    case 'replace':
    case 'import':
      return
  }
}
