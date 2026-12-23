import type { Bookmark } from '@orden/contracts'
import { folderOf, invoke, log, nameOf, quietly } from '../../platform/src/api'
import { copyAgain, type Copies } from './copying'
import type { FileAction } from '../../file-undo/src/api'
import { eachStep, type Inside, putBack, stayed, stepsOf, writesOf } from './undoing'
import { services } from './services'

export interface DoesAgain extends Copies {
  move(from: string, intoFolder: string, how?: 'carries'): Promise<void>
  rename(path: string, name: string): Promise<void>
  remove(path: string, isFolder: boolean): Promise<void>
  redoFileAction(only?: FileAction): Promise<void>
  fileCame(path: string, kind: 'file' | 'folder', key?: string, back?: string): Promise<void>
  readonly bookmarks: { turn(root: string, from: Bookmark[], to: Bookmark[]): void }
  loadTree(): Promise<void>
  persist(): void
  takesWritesAt(...paths: string[]): Promise<boolean>
}
export async function redoLastFileAction(ws: DoesAgain, only?: FileAction): Promise<void> {
  const action = ws.undone.next
  if (!action || (only && only !== action)) return
  const redo = () =>
    eachStep(stepsOf(action), (step) => again(ws, step).then(() => null, notAgain(step)), services().redoOutside)
  const left = (await ws.takesWritesAt(...writesOf(action)))
    ? await ws.undone.within(() => ws.undone.batch(redo))
    : stepsOf(action)
  if (action.kind === 'many') action.steps = [...left]
  if (left.length) await stayed(ws.undone, 'next', (step) => ws.redoFileAction(step))
  else ws.undone.giveUp(action)
  await ws.loadTree()
  ws.persist()
}
const notAgain = (step: Inside) => (error: unknown) => {
  log('warn', `redo: ${step.kind} not done again - ${String(error)}`)
  return step
}
const emptied = (path: string) => invoke('remove_empty_folder', { path }).catch(quietly)
async function again(ws: DoesAgain, action: Inside): Promise<void> {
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
    case 'keep': {
      const { moving } = await import('./list-landing.svelte')
      moving(() => ws.bookmarks.turn(action.root, action.before, action.after))
      ws.undone.record(action)
      break
    }
    case 'copy':
      await copyAgain(ws, action)
      break
    case 'archive':
    case 'unarchive':
      await services().archiveAgain(action)
      break
    case 'merge':
    case 'split':
    case 'extract':
    case 'replace':
    case 'import':
      return
  }
}
