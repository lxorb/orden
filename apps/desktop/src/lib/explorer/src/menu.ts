import type { IconNode } from 'lucide'
import ArrowDownAZ from 'lucide/dist/esm/icons/arrow-down-a-z.mjs'
import ArrowDownWideNarrow from 'lucide/dist/esm/icons/arrow-down-wide-narrow.mjs'
import ArrowUpNarrowWide from 'lucide/dist/esm/icons/arrow-up-narrow-wide.mjs'
import CalendarPlus from 'lucide/dist/esm/icons/calendar-plus.mjs'
import ClipboardPaste from 'lucide/dist/esm/icons/clipboard-paste.mjs'
import Clock from 'lucide/dist/esm/icons/clock.mjs'
import Copy from 'lucide/dist/esm/icons/copy.mjs'
import CopyPlus from 'lucide/dist/esm/icons/copy-plus.mjs'
import ExternalLink from 'lucide/dist/esm/icons/external-link.mjs'
import Eye from 'lucide/dist/esm/icons/eye.mjs'
import Folder from 'lucide/dist/esm/icons/folder.mjs'
import FolderInput from 'lucide/dist/esm/icons/folder-input.mjs'
import FolderPlus from 'lucide/dist/esm/icons/folder-plus.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Pin from 'lucide/dist/esm/icons/pin.mjs'
import Ruler from 'lucide/dist/esm/icons/ruler.mjs'
import Scissors from 'lucide/dist/esm/icons/scissors.mjs'
import Shapes from 'lucide/dist/esm/icons/shapes.mjs'
import SquareArrowOutUpRight from 'lucide/dist/esm/icons/square-arrow-out-up-right.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import { copyText } from '../../ui-controls/src/api'
import { fileClipboard, workspace } from '../../workspace/src/api'
import { DIVIDER, type MenuEntry, TRASH_X } from '../../ui-kit/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { carry, changeable, duplicate, newFolder, otherFolder, paste, removeForGood, trash } from './changes'
import { type Entry, openWithSystem } from './commands'
import { inASpace, openFile, ordenOpens } from './open'
import { pins } from './pins.svelte'
import type { SortKey } from './order'
import { explorerPrefs } from './prefs.svelte'
import { viewOf, type ExplorerView } from './view.svelte'

type Row = [when: unknown, label: string, icon: IconNode, run: () => unknown, shortcut?: string, danger?: 'danger']
const rowsOf = (all: readonly (Row | typeof DIVIDER)[]): MenuEntry[] =>
  all.flatMap((one) => {
    if (one === DIVIDER) return [DIVIDER]
    const [when, label, icon, run, shortcut, danger] = one
    if (!when) return []
    const hint = shortcut === undefined ? {} : { hint: shortcuts.hint(shortcut) }
    return [{ label, icon, ...hint, ...(danger ? { danger: true } : {}), run: () => void run() }]
  })
const otherViews = (view: ExplorerView): ExplorerView[] =>
  workspace.panes.all.flatMap((pane) => {
    const tab = workspace.showing(pane.id)
    return tab?.kind === 'explorer' && tab !== view.tab ? [viewOf(tab)] : []
  })
export function rowMenu(view: ExplorerView, entry: Entry): MenuEntry[] {
  if (!view.picked.names.has(entry.name)) view.pick(entry.name, 'one')
  const paths = view.chosen
  const path = view.pathOf(entry.name)
  const { folder } = entry
  const writes = changeable(view)
  const other = otherFolder(otherViews(view)) ?? ''
  const outside = paths.some((one) => !inASpace(one))
  const rename = () => {
    if (paths.length > 1) view.renamingMany = paths
    else view.renaming = entry.name
  }
  return rowsOf([
    [true, 'Open', SquareArrowOutUpRight, () => (folder ? view.go(path) : openFile(path))],
    [!folder && ordenOpens(path), 'Open with the system app', ExternalLink, () => openWithSystem(path)],
    DIVIDER,
    [writes, 'Cut', Scissors, () => fileClipboard.hold(paths, true), 'fixed.cut'],
    [true, 'Copy', Copy, () => fileClipboard.hold(paths, false), 'fixed.copy'],
    [writes && folder && fileClipboard.paths.length, 'Paste', ClipboardPaste, () => paste(view, path), 'fixed.paste'],
    [other, 'Copy to the other pane', Copy, () => carry(view, paths, other, 'copy')],
    [other && writes, 'Move to the other pane', FolderInput, () => carry(view, paths, other, 'move')],
    DIVIDER,
    [writes, 'Duplicate', CopyPlus, () => duplicate(view, paths)],
    [writes, 'Rename', Pencil, rename, 'tree.rename'],
    [true, 'Copy path', Copy, () => copyText(paths.join('\n'))],
    [folder && !pins.has(path), 'Pin to Places', Pin, () => pins.pin(path)],
    DIVIDER,
    [writes, 'Move to Trash', Trash2, () => trash(view, paths), 'tree.delete', 'danger'],
    [writes && outside, 'Delete for good', TRASH_X, () => removeForGood(view, paths), 'explorer.delete', 'danger'],
  ])
}
export function roomMenu(view: ExplorerView): MenuEntry[] {
  const writes = changeable(view)
  return [
    ...rowsOf([
      [writes, 'New folder', FolderPlus, () => newFolder(view), 'explorer.new-folder'],
      [writes && fileClipboard.paths.length, 'Paste', ClipboardPaste, () => paste(view), 'fixed.paste'],
      DIVIDER,
    ]),
    {
      label: 'Hidden files',
      icon: Eye,
      hint: shortcuts.hint('explorer.hidden'),
      checked: explorerPrefs.hidden,
      run: () => explorerPrefs.toggle('hidden'),
    },
  ]
}
const SORTS: [key: SortKey, label: string, icon: IconNode][] = [
  ['name', 'Name', ArrowDownAZ],
  ['modified', 'Modified', Clock],
  ['created', 'Created', CalendarPlus],
  ['size', 'Size', Ruler],
  ['kind', 'Kind', Shapes],
  ['folder', 'Folder', Folder],
]
export function sortMenu(view: ExplorerView): MenuEntry[] {
  const { key, down } = view.sort
  return [
    ...SORTS.filter(([one]) => one !== 'folder' || view.search).map(([one, label, icon]) => ({
      label,
      icon,
      checked: key === one,
      run: () => explorerPrefs.sortOn(one),
    })),
    DIVIDER,
    { label: 'Ascending', icon: ArrowUpNarrowWide, checked: !down, run: () => explorerPrefs.sortTurned(false) },
    { label: 'Descending', icon: ArrowDownWideNarrow, checked: down, run: () => explorerPrefs.sortTurned(true) },
  ]
}
