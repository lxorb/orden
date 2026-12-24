import type { Bookmark } from '@orden/contracts'
import { folderOf, invoke, joinPath, log, nameOf, quietly } from '../../platform/src/api'
import { copyAgain, type Copies } from './copying'
import { unixLines } from '../../documents/src/api'
import { changeText, type Make } from '../../file-writes/src/api'
import { type FileAction, type FileStep, type Rewrote, stepsOf } from '../../file-undo/src/api'
import { bookmarksTurned, eachStep, type Inside, putBack, type PutsBack, stayed, undoOf, writesOf } from './undoing'
import { services } from './services'

export interface DoesAgain extends Copies {
  move(from: string, intoFolder: string, how?: 'carries'): Promise<void>
  rename(path: string, name: string): Promise<void>
  remove(path: string, isFolder: boolean): Promise<void>
  redoFileAction(only?: FileAction): Promise<void>
  puttingBack: PutsBack['puttingBack']
  fileCame: PutsBack['fileCame']
  readonly bookmarks: { turn(root: string, from: Bookmark[], to: Bookmark[]): void }
  loadTree(): Promise<void>
  takesWritesAt(...paths: string[]): Promise<boolean>
}
export async function redoLastFileAction(ws: DoesAgain, only?: FileAction): Promise<void> {
  const action = ws.undone.next
  if (!action || (only && only !== action)) return
  const redo = () =>
    eachStep(stepsOf(action), (step) => again(ws, step, action).catch(notAgain(step)), services().redoOutside)
  const left = (await ws.takesWritesAt(...writesOf(action)))
    ? await ws.undone.within(() => ws.undone.batch(redo))
    : stepsOf(action)
  if (action.kind === 'many') action.steps = [...left]
  if (left.length) stayed(ws.undone, 'next', (step) => ws.redoFileAction(step))
  else ws.undone.giveUp(action)
  await ws.loadTree()
}
const notAgain = (step: Inside) => (error: unknown) => {
  log('warn', `redo: ${step.kind} not done again - ${String(error)}`)
  return step
}
const emptied = (path: string) => invoke('remove_empty_folder', { path }).catch(quietly)
type Replaced = Extract<Inside, { kind: 'replace' }>
async function wordsAgain(ws: DoesAgain, step: Replaced): Promise<Replaced | null> {
  const done: Rewrote[] = []
  const left: Replaced['notes'] = []
  for (const note of step.notes) {
    const { path, undid = { before: note.after, after: note.content } } = note
    const [before, after] = [unixLines(undid.after), unixLines(undid.before)]
    const make: Make = (now) => (now === before || now === after ? after : null)
    try {
      const { kind } = await changeText(ws, path, make, { cause: null })
      if (kind === 'left') throw new Error('it says something else now')
      done.push({ path, before, after })
    } catch (error) {
      log('warn', `redo: the words in ${path} are not put back - ${String(error)}`)
      left.push(note)
    }
  }
  if (done.length) ws.undone.record(undoOf(done))
  step.notes = left
  return left.length ? step : null
}
async function again(ws: DoesAgain, action: Inside, whole: FileAction): Promise<FileStep | null> {
  const landed = async (meant: string, at: string) => {
    if (at !== meant) await ws.undone.moved(meant, at, stepsOf(whole))
  }
  switch (action.kind) {
    case 'move': {
      if (action.follows) break
      const to = joinPath(folderOf(action.to), nameOf(action.from))
      if (action.carries) (await import('./moving-space')).followsTo(to)
      await ws.undone.within(() => ws.move(action.from, folderOf(to), action.carries ? 'carries' : undefined), null)
      if (action.carries) await (await import('./moving-space')).tabsFollow(to)
      await landed(action.to, to)
      break
    }
    case 'rename':
      await ws.undone.within(() => ws.rename(action.from, nameOf(action.to)), null)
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
        const path = await invoke('fresh_folder', { path: action.path })
        await ws.fileCame(path, 'folder', null, undefined, null)
        ws.undone.record({ kind: 'create', path, folder: true })
        break
      }
      const path = await putBack(ws, { ...action, kind: 'delete', content: action.content ?? '' })
      ws.undone.record({ kind: 'create', path })
      await landed(action.path, path)
      break
    }
    case 'keep':
      await bookmarksTurned(ws, action.root, action.before, action.after)
      ws.undone.record(action)
      break
    case 'copy':
      await copyAgain(ws, action)
      break
    case 'archive':
    case 'unarchive':
      await services().archiveAgain(action)
      break
    case 'replace':
      return wordsAgain(ws, action)
    case 'merge':
    case 'split':
    case 'extract':
    case 'import':
      break
  }
  return null
}
