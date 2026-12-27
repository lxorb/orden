import { onceLoaded, portOf, pressLoaded } from '@orden/contracts'
import {
  bookmarkDrag,
  caughtFiles,
  currentPlatform,
  dragged,
  explorerDragged,
  isExplorerDrag,
  isFileDrop,
  isLinkDrop,
  isTreeDrag,
  landing,
} from '../../ui-kit/src/api'
import { keeping } from '../../file-ops/src/api'
import { movedTo, spaceHolding } from '../../platform/src/api'
import { workspace } from './workspace.svelte'

const controls = onceLoaded(() => import('../../ui-controls/src/api'))
const essentials = onceLoaded(() => import('./essentials.svelte'))
class FileClipboard {
  paths = $state<string[]>([])
  cut = $state(false)
  private readonly cutting = $derived(new Set(this.cut ? this.paths : []))
  hold(paths: readonly string[], cut: boolean) {
    this.paths = [...paths]
    this.cut = cut
  }
  isCut(path: string): boolean {
    return this.cutting.has(path)
  }
  moved(from: string, to: string) {
    const now = this.paths.map((path) => movedTo(path, from, to) ?? path)
    if (!now.some((path, at) => path !== this.paths[at])) return
    this.paths = now
  }
  spaceMoved(from: string, to: string) {
    this.moved(from, to)
  }
  gone(path: string) {
    const kept = this.paths.filter((one) => movedTo(one, path, path) === null)
    if (kept.length === this.paths.length) return
    this.paths = kept
  }
  async paste(into: string) {
    const { paths, cut } = this
    if (!paths.length) return
    const explorer = portOf('explorer.carry')
    const outside = paths.some((one) => spaceHolding(workspace.spaces, one) === null)
    if (cut) this.hold([], false)
    const left =
      outside && explorer.ok
        ? await explorer.value.carry(paths, into, cut ? 'move' : 'copy')
        : cut
          ? (await workspace.moveLeaving(paths, into)).left
          : await workspace.copyMany(paths, into)
    if (cut && left.length && !this.paths.length) this.hold(left, true)
  }
}
export const fileClipboard = new FileClipboard()
workspace.fileOps.follow(keeping(fileClipboard))
export const listMotion: {
  before: () => ReadonlySet<string> | null
  after: (was: ReadonlySet<string> | null) => void
} = { before: () => null, after: () => undefined }
export function moving(change: () => void): void {
  const was = listMotion.before()
  change()
  listMotion.after(was)
}
export function dropOnList(event: DragEvent, folder: string) {
  const transfer = event.dataTransfer
  const explorer = portOf('explorer.carry')
  if (transfer && isExplorerDrag(transfer) && !isTreeDrag(transfer) && explorer.ok) {
    void explorer.value.carry(explorerDragged(transfer), folder, 'copy')
    return
  }
  if (transfer && isFileDrop(transfer)) {
    const caught = caughtFiles(transfer)
    void pressLoaded(controls)
      .then(({ filesUnder }) => filesUnder(caught))
      .then((files) => workspace.bringIn(files, folder))
    return
  }
  const sites = portOf('web.sites')
  if (transfer && isLinkDrop(transfer) && sites.ok) {
    void sites.value.dropped(folder, transfer.getData('text/uri-list'), transfer.getData('text/html'))
    return
  }
  const tile = landing(event, currentPlatform()) && bookmarkDrag.is(transfer)
  const at = tile ? workspace.bookmarks.indexOf(bookmarkDrag.of(transfer)?.mark ?? null) : null
  if (at !== null) {
    void pressLoaded(essentials).then((one) => one.unkeepInto(at, folder))
    return
  }
  const paths = dragged(transfer)
  if (!paths.length) return
  if (landing(event, currentPlatform()) === 'copy') void workspace.copyMany(paths, folder)
  else void workspace.moveMany(paths, folder)
}
