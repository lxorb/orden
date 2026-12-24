import { type PickedFile, webPages, pressLoaded } from '@orden/contracts'
import {
  caughtFiles,
  carriedNothing,
  carryFromExplorer,
  dragged,
  explorerDragged,
  isExplorerDrag,
  isFileDrop,
  isTreeDrag,
  message,
} from '../../ui-kit/src/api'
import { identifier, invoke, joinPath, platform, quietly } from '../../platform/src/api'
import type { OutsideStep } from '../../file-undo/src/api'
import { fileAsking, workspace } from '../../workspace/src/api'
import { carry, freeName, landsIn, record, takenNames } from './changes'
import { deleteForGood, listFolder, renameTo } from './commands'
import { inASpace } from './open'
import type { ExplorerView } from './view.svelte'

export function startDrag(event: DragEvent, paths: string[]) {
  if (!event.dataTransfer || !paths.length) return
  carryFromExplorer(
    event.dataTransfer,
    paths,
    paths.every((one) => inASpace(one)),
  )
  webPages().carryIn(paths)
}
export function endDrag() {
  webPages().carriedIn()
  carriedNothing()
}
const takes = (transfer: DataTransfer | null): boolean =>
  isExplorerDrag(transfer) || isTreeDrag(transfer) || isFileDrop(transfer)
export function dropHow(event: DragEvent): 'copy' | 'move' {
  const copying = platform() === 'macos' ? event.altKey : event.ctrlKey
  return copying || isFileDrop(event.dataTransfer) ? 'copy' : 'move'
}
export function over(event: DragEvent, view: ExplorerView, folder: string): boolean {
  if (!takes(event.dataTransfer) || !landsIn(view, folder)) return false
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = dropHow(event)
  return true
}
export function dropInto(view: ExplorerView, event: DragEvent, folder: string) {
  const transfer = event.dataTransfer
  if (!transfer || !takes(transfer)) return
  event.preventDefault()
  const how = dropHow(event)
  if (isFileDrop(transfer)) {
    const caught = caughtFiles(transfer)
    void pressLoaded(() => import('../../ui-controls/src/api'))
      .then(({ filesUnder }) => filesUnder(caught))
      .then((files) => writeInto(view, files, folder))
    return
  }
  const paths = isExplorerDrag(transfer) ? explorerDragged(transfer) : dragged(transfer)
  carriedNothing()
  if (paths.length) void carry(view, paths, folder, how)
}
export const WRITTEN_AT_ONCE = 8 * 1024 * 1024
async function* pieces(file: PickedFile): AsyncGenerator<Uint8Array> {
  if (!file.slice || file.size === undefined) {
    yield new Uint8Array(await file.arrayBuffer())
    return
  }
  for (let at = 0; at === 0 || at < file.size; at += WRITTEN_AT_ONCE) {
    yield new Uint8Array(await file.slice(at, at + WRITTEN_AT_ONCE).arrayBuffer())
  }
}
export async function writeInto(view: ExplorerView, files: readonly PickedFile[], folder: string) {
  if (!files.length) return
  if (inASpace(folder)) {
    await workspace.bringIn(files, folder)
    await view.reload()
    return
  }
  if (files.length > 1) {
    const { mayChange } = await fileAsking()
    const rows = files.map(({ name }) => ({ name, folder: false, files: 1 }))
    if (!(await mayChange('Copy', rows, { to: folder }))) return
  }
  const made: OutsideStep[] = []
  try {
    const listing = await listFolder(folder)
    const taken = takenNames(listing.entries.map((one) => one.name))
    for (const [top, some] of byTop(files)) {
      const name = freeName(taken, top.trim())
      taken.add(name.toLowerCase())
      made.push({ op: 'made', path: await landed(listing.path, name, some) })
    }
  } catch (error) {
    view.tell(message(error, 'could not copy this'))
  }
  record(made)
  await view.reload()
}
function byTop(files: readonly PickedFile[]): [string, PickedFile[]][] {
  const folders = new Map<string, PickedFile[]>()
  const all: [string, PickedFile[]][] = []
  for (const file of files) {
    const path = (file.webkitRelativePath?.length ? file.webkitRelativePath : file.name).split('/')
    const [top = ''] = path
    const held = path.length > 1 ? folders.get(top) : undefined
    if (held) held.push(file)
    else {
      const some = [file]
      all.push([top, some])
      if (path.length > 1) folders.set(top, some)
    }
  }
  return all
}
async function landed(folder: string, name: string, files: readonly PickedFile[]): Promise<string> {
  const held = `.${identifier()}.orden.tmp`
  try {
    for (const file of files) {
      const [, ...rest] = file.webkitRelativePath?.split('/') ?? []
      const under = [held, ...rest].join('/')
      let more = false
      for await (const bytes of pieces(file)) {
        await invoke('explorer_write', { folder, under, bytes, ...(more ? { more } : {}) })
        more = true
      }
    }
    return await renameTo(joinPath(folder, held), name)
  } catch (error) {
    await deleteForGood([joinPath(folder, held)]).catch(quietly)
    throw error
  }
}
