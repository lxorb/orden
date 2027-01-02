import Archive from 'lucide/dist/esm/icons/archive.mjs'
import ArchiveRestore from 'lucide/dist/esm/icons/archive-restore.mjs'
import Database from 'lucide/dist/esm/icons/database.mjs'
import Layers from 'lucide/dist/esm/icons/layers.mjs'
import SearchCheck from 'lucide/dist/esm/icons/search-check.mjs'
import Share from 'lucide/dist/esm/icons/share.mjs'
import Sticker from 'lucide/dist/esm/icons/sticker.mjs'
import Star from 'lucide/dist/esm/icons/star.mjs'
import StarOff from 'lucide/dist/esm/icons/star-off.mjs'
import Trash from 'lucide/dist/esm/icons/trash-2.mjs'
import { type Bookmark, onceLoaded, portOf, pressLoaded } from '@orden/contracts'
import { isPlaneTarget, isTermTarget, isWebTarget } from '@orden/markdown/links'
import { DIVIDER, type MenuEntry, type MenuItem } from '../../ui-kit/src/api'
import { iconChoice } from '../../icon-picker/src/api'
import { canShareItem, canWriteAt, shareThisFile } from '../../sharing/src/api'
import { isDesktop, isMarkdownPath, withinSpace } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { entryAt, folderNote } from '../../tree/src/api'

const essentials = (all: boolean, run: () => void): MenuEntry[] => [
  { label: all ? 'Remove from Essentials' : 'Add to Essentials', icon: all ? StarOff : Star, run },
]
export function bookmarkEntry(mark: Bookmark | null): MenuEntry[] {
  return mark ? essentials(workspace.bookmarks.has(mark), () => workspace.bookmarks.toggle(mark)) : []
}
export function searchAgainEntry(path: string | null | undefined): MenuEntry[] {
  return path && workspace.excluded.names(path)
    ? [{ label: 'Search here again', icon: SearchCheck, run: () => workspace.excluded.toggle(path) }]
    : []
}
type Away = Extract<MenuItem, { icon: unknown }>
function archiveEntry(paths: readonly string[], [path, ...more] = paths): Away[] {
  const root = workspace.activeSpace?.root
  const archiving = portOf('archive')
  if (path === undefined || !root || withinSpace(root, path) === null || !archiving.ok) return []
  return !more.length && workspace.archive.has(path)
    ? [{ label: 'Unarchive', icon: ArchiveRestore, run: () => void archiving.value.unarchive(path) }]
    : [{ label: 'Archive', icon: Archive, run: () => void archiving.value.archive(paths) }]
}
export function awayEntries(asked: string | null | readonly string[]): (Away | typeof DIVIDER)[] {
  const paths = typeof asked === 'string' ? [asked] : (asked ?? [])
  if (!paths.length || !paths.every((path) => !workspace.outside(path) && canWriteAt(path))) return []
  const count = workspace.deletable(paths).length
  const many = { label: count === 1 ? 'Delete 1 item' : `Delete ${count} items`, disabled: count === 0 }
  return [
    DIVIDER,
    ...archiveEntry(paths),
    {
      ...(paths.length > 1 ? many : { label: 'Delete' }),
      icon: Trash,
      danger: true,
      run: () => void pressLoaded(rowMenus).then(({ removeAsking }) => removeAsking(paths)),
    },
  ]
}
export function iconEntries(path: string | null | undefined, folder = false): MenuEntry[] {
  if (!path || !canWriteAt(path)) return []
  const web = isWebTarget(path) && !/\.webloc$/i.test(path.trim())
  const term = isTermTarget(path)
  const kept = web || term || isMarkdownPath(path) || isPlaneTarget(path)
  const mapped = folder || !kept
  return [
    {
      label: 'Choose an icon',
      icon: Sticker,
      run: () => (mapped ? iconChoice.folder(path) : iconChoice.file(path)),
    },
  ]
}
export const stackRow = (paneId: string) => ({
  label: workspace.stacked(paneId) ? 'Unstack tabs' : 'Stack tabs',
  icon: Layers,
  disabled: !workspace.canStack(paneId),
  run: () => workspace.toggleStacked(paneId),
})
export const stackEntries = (paneId: string): MenuEntry[] =>
  workspace.canStack(paneId) ? [stackRow(paneId), DIVIDER] : []
export function shareEntry(path: string | null | undefined): MenuEntry[] {
  return path && canShareItem(path) ? [{ label: 'Share', icon: Share, run: () => void shareThisFile(path) }] : []
}
export function webDataEntry(entry: { path: string; is_dir: boolean }): MenuEntry[] {
  const { path } = entry
  const sites = portOf('web.sites')
  if (!isDesktop || entry.is_dir || !/\.url$/i.test(path) || !canWriteAt(path) || !sites.ok) return []
  return [{ label: 'Web data', icon: Database, keep: true, run: () => void sites.value.showData(path) }]
}
export function bookmarkAll(paths: readonly string[]): MenuEntry[] {
  const marks = paths.flatMap((path) => {
    const entry = entryAt(workspace.tree, path)
    const mark = entry && workspace.bookmarks.forEntry(folderNote(entry) ?? entry)
    return mark ? [mark] : []
  })
  if (!marks.length) return []
  return essentials(
    marks.every((mark) => workspace.bookmarks.has(mark)),
    () => workspace.bookmarks.toggleAll(marks),
  )
}
export const rowMenus = onceLoaded(() => import('./row-menu'))
