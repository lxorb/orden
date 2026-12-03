import CopyPlus from 'lucide/dist/esm/icons/copy-plus.mjs'
import AppWindow from 'lucide/dist/esm/icons/app-window.mjs'
import Archive from 'lucide/dist/esm/icons/archive.mjs'
import FilePlus from 'lucide/dist/esm/icons/file-plus.mjs'
import Files from 'lucide/dist/esm/icons/files.mjs'
import FolderInput from 'lucide/dist/esm/icons/folder-input.mjs'
import GitCompare from 'lucide/dist/esm/icons/git-compare.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Trash from 'lucide/dist/esm/icons/trash-2.mjs'
import Wallpaper from 'lucide/dist/esm/icons/wallpaper.mjs'
import { type Entry, portOf } from '@orden/contracts'
import { foreignCopy } from '@orden/sync-core'
import { isChatTarget } from '@orden/markdown/links'
import { moveTargets, type MoveTarget, movesInto, folderNote, nestedIn, entryAt } from '../../tree/src/api'
import { hiddenKinds, type KindName } from '../../gates/src/api'
import { kindLabel, newKinds } from '../../new-here/src/api'
import { MARKS } from '../../marks/src/api'
import { DIVIDER, type MenuEntry, viewport } from '../../ui-kit/src/api'
import { archiveEntry, iconEntries, searchAgainEntry, webDataEntry } from './api'
import { rowName, folderOf, isMarkdownPath, isPicturePath, relativeTo, joinPath, within } from '../../platform/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { workspace, howFor } from '../../workspace/src/api'

export function rowMenu(entry: Entry): MenuEntry[] {
  const several = selectionMenu(entry)
  if (several) return several
  const own = folderNote(entry)
  const holds = entry.is_dir || isMarkdownPath(entry.name)
  const marked = own ?? entry
  const inside = entry.is_dir && nestedIn(entry).length > 0
  if (!canWriteAt(entry.path)) return readOnlyMenu(entry)
  return [
    ...openEntry(entry),
    ...compareEntry(entry).flatMap((one) => [one, DIVIDER]),
    ...(holds && hiddenKinds.offers('note')
      ? [
          {
            label: 'New note inside',
            icon: FilePlus,
            run: () => void workspace.createInside(entry.path),
            more: () => Promise.resolve(newFileRows(entry.path)),
          },
        ]
      : []),
    DIVIDER,
    { label: 'Rename', icon: Pencil, run: () => workspace.startRenaming(entry.path) },
    ...moveEntry(entry),
    ...iconEntries(marked.path, entry.is_dir && !own),
    ...wallpaperEntry(entry),
    ...webDataEntry(entry),
    ...searchAgainEntry(entry.path),
    ...archiveEntry(entry.path),
    {
      label: 'Duplicate',
      icon: CopyPlus,
      hint: shortcuts.hint('tree.duplicate'),
      run: () => void workspace.duplicate(entry.path),
    },
    DIVIDER,
    { label: 'Delete', icon: Trash, danger: true, run: () => void removeRow(entry, marked, inside) },
  ]
}
function readOnlyMenu(entry: Entry): MenuEntry[] {
  return [
    ...openEntry(entry),
    ...compareEntry(entry).flatMap((one) => [one, DIVIDER]),
    ...wallpaperEntry(entry),
    ...webDataEntry(entry),
    ...searchAgainEntry(entry.path),
  ]
}
function openEntry(entry: Entry): MenuEntry[] {
  if (!viewport.touch || (entry.is_dir && !folderNote(entry))) return []
  return [
    {
      label: 'Open in new tab',
      icon: AppWindow,
      run: () => void workspace.openRow(entry.path, howFor('front')),
    },
    DIVIDER,
  ]
}
function wallpaperEntry(entry: Entry): MenuEntry[] {
  if (entry.is_dir || !isPicturePath(entry.name)) return []
  return [
    {
      label: 'Use as wallpaper',
      icon: Wallpaper,
      run: () => void import('../../theme-looks/src/api').then(({ wallpaper }) => wallpaper.takeFrom(entry.path)),
    },
  ]
}
function selectionMenu(entry: Entry): MenuEntry[] | null {
  if (!workspace.isSelected(entry.path) || workspace.selection.length < 2) return null
  const paths = [...workspace.selection]
  if (!paths.every((path) => canWriteAt(path))) {
    return [{ label: 'Open all', icon: Files, run: () => void openAll(paths) }]
  }
  const count = workspace.deletable(paths).length
  return [
    { label: 'Open all', icon: Files, run: () => void openAll(paths) },
    DIVIDER,
    ...(viewport.touch ? [{ label: 'Move', icon: FolderInput, run: () => void moveAllTo(paths) }] : []),
    ...archiveAll(paths),
    DIVIDER,
    {
      label: count === 1 ? 'Delete 1 item' : `Delete ${count} items`,
      icon: Trash,
      danger: true,
      disabled: count === 0,
      run: () => void removeAsking(paths),
    },
  ]
}
function compareEntry(entry: Entry): MenuEntry[] {
  const copy = entry.is_dir ? null : foreignCopy(entry.name)
  const original = copy && entryAt(workspace.tree, joinPath(folderOf(entry.path), copy.original))
  if (!original || original.is_dir) return []
  return [{ label: 'Compare with original', icon: GitCompare, run: () => void compare(original.path, entry.path) }]
}
async function compare(original: string, copy: string) {
  await workspace.openRow(original)
  await workspace.openAside(copy)
}
async function openAll(paths: readonly string[]) {
  const [first, ...rest] = paths
  if (first === undefined) return
  await workspace.openRow(first)
  for (const path of rest) await workspace.openRow(path, howFor('behind'))
}
function archiveAll(paths: readonly string[]): MenuEntry[] {
  const [first] = paths
  const archiving = portOf('archive')
  if (first === undefined || !archiving.ok || !archiveEntry(first).length) return []
  return [{ label: 'Archive', icon: Archive, run: () => void archiving.value.archive(paths) }]
}
const targetsFor = (moving: string | null) =>
  moveTargets({
    moving,
    tree: workspace.tree,
    spaces: workspace.spaces,
    here: workspace.activeSpace?.root ?? null,
  })
function moveEntry(entry: Entry): MenuEntry[] {
  if (!viewport.touch) return []
  const targets = targetsFor(entry.path).filter((target) => canWriteAt(target.id))
  return targets.length ? [{ label: 'Move', icon: FolderInput, run: () => void moveInto([entry.path], targets) }] : []
}
function moveAllTo(paths: readonly string[]) {
  const each = paths.map((path) => new Set(targetsFor(path).map((target) => target.id)))
  const targets = targetsFor(null).filter(
    (target) =>
      canWriteAt(target.id) &&
      movesInto(paths, target.id) &&
      paths.every((path, at) => each[at]?.has(target.id) === true || folderOf(path) === target.id),
  )
  return moveInto([...paths], targets)
}
async function moveInto(paths: string[], targets: MoveTarget[]) {
  const { prompt } = await import('../../ui-kit/src/api')
  const into = await prompt.find({ title: 'Move to', options: targets })
  if (into) await workspace.moveMany(paths, into)
}
async function removeRow(entry: Entry, marked: Entry, inside: boolean) {
  if (workspace.keepsArchived(entry.path)) {
    await refuseDeleting([entry.path])
    return
  }
  if (!inside) {
    if (await chatsKept([entry.path])) return
    await workspace.remove(entry.path, entry.is_dir)
    return
  }
  const { prompt } = await import('../../ui-kit/src/api')
  const sure = await prompt.confirm({
    title: `Delete ${rowName(marked.name, marked.is_dir)}?`,
    detail: 'The notes inside it go too.',
    confirmLabel: 'Delete',
    danger: true,
  })
  if (sure) await workspace.remove(entry.path, true)
}
async function chatsKept(paths: readonly string[]): Promise<boolean> {
  const chats = portOf('chats')
  const going = [...new Set([...paths, ...workspace.files.map((one) => one.path)])].filter(
    (path) => isChatTarget(path) && paths.some((one) => within(one, path) !== null),
  )
  if (!chats.ok || !going.length) return false
  return !(await chats.value.mayDelete(going))
}
export async function removeAsking(paths: readonly string[]) {
  if (await chatsKept(paths)) return
  await workspace.removeMany([...paths])
}
export async function refuseDeleting(paths: readonly string[]) {
  const root = workspace.activeSpace?.root ?? ''
  const held = [...workspace.archive.keysOf(root)].filter((one) =>
    paths.some((path) => {
      const at = relativeTo(root, path)
      return one === at || one.startsWith(`${at}/`)
    }),
  ).length
  const { prompt } = await import('../../ui-kit/src/api')
  const show = await prompt.confirm({
    title: 'Nothing archived is deleted',
    detail: held === 1 ? '1 archived item inside' : `${held} archived items inside`,
    confirmLabel: 'Show them',
  })
  const archiving = portOf('archive')
  if (show && archiving.ok) await archiving.value.show(null)
}
const MAKERS: Partial<Record<KindName, (folder?: string) => unknown>> = {
  note: (folder) => workspace.createNote(folder),
  canvas: (folder) => workspace.createCanvas(folder),
  pages: (folder) => workspace.createPages(folder),
  web: (folder) => workspace.createWebsite(folder),
}
export function newFileRows(inside?: string): MenuEntry[] {
  const into = inside ?? workspace.activeSpace?.root
  if (into !== undefined && !canWriteAt(into)) return []
  const kinds = new Map(newKinds().map((one) => [one.kind, one]))
  return hiddenKinds.shown.flatMap((kind) => {
    const make = MAKERS[kind]
    if (!make) return []
    const run = inside ? () => void workspace.createInside(inside, make) : () => void make()
    const row = kinds.get(kind)
    return [{ label: kindLabel(kind), icon: row ? (row.icon ?? MARKS[row.mark]) : FilePlus, run }]
  })
}
