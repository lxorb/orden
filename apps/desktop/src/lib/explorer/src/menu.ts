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
import { carry, changeable, duplicate, newFolder, paste, removeForGood, trash } from './changes'
import { type Entry, openWithSystem } from './commands'
import { inASpace, openFile, ordenOpens } from './open'
import { places } from './places.svelte'
import type { SortKey } from './order'
import { explorerPrefs } from './prefs.svelte'
import { viewOf, type ExplorerView } from './view.svelte'

function otherFolder(view: ExplorerView): string | null {
  for (const pane of workspace.panes.all) {
    const tab = workspace.showing(pane.id)
    if (tab?.kind !== 'explorer' || tab === view.tab) continue
    const folder = viewOf(tab).listing?.path
    if (folder && viewOf(tab).listing?.own === false) return folder
  }
  return null
}
export function rowMenu(view: ExplorerView, entry: Entry): MenuEntry[] {
  if (!view.picked.names.has(entry.name)) view.pick(entry.name, 'one')
  const paths = view.chosen
  const path = view.pathOf(entry.name)
  const writes = changeable(view)
  const other = otherFolder(view)
  const outside = paths.some((one) => !inASpace(one))
  return [
    {
      label: 'Open',
      icon: SquareArrowOutUpRight,
      run: () => (entry.folder ? void view.go(path) : void openFile(path)),
    },
    ...(!entry.folder && ordenOpens(path)
      ? [{ label: 'Open with the system app', icon: ExternalLink, run: () => void openWithSystem(path) }]
      : []),
    DIVIDER,
    ...(writes
      ? [
          {
            label: 'Cut',
            icon: Scissors,
            hint: shortcuts.hint('fixed.cut'),
            run: () => fileClipboard.hold(paths, true),
          },
        ]
      : []),
    {
      label: 'Copy',
      icon: Copy,
      hint: shortcuts.hint('fixed.copy'),
      run: () => fileClipboard.hold(paths, false),
    },
    ...(writes && entry.folder && fileClipboard.paths.length
      ? [
          {
            label: 'Paste',
            icon: ClipboardPaste,
            hint: shortcuts.hint('fixed.paste'),
            run: () => void paste(view, path),
          },
        ]
      : []),
    ...(other
      ? [
          { label: 'Copy to the other pane', icon: Copy, run: () => void carry(view, paths, other, 'copy') },
          ...(writes
            ? [
                {
                  label: 'Move to the other pane',
                  icon: FolderInput,
                  run: () => void carry(view, paths, other, 'move'),
                },
              ]
            : []),
        ]
      : []),
    DIVIDER,
    ...(writes
      ? [
          { label: 'Duplicate', icon: CopyPlus, run: () => void duplicate(view, paths) },
          {
            label: 'Rename',
            icon: Pencil,
            hint: shortcuts.hint('tree.rename'),
            run: () => {
              if (paths.length > 1) view.renamingMany = paths
              else view.renaming = entry.name
            },
          },
        ]
      : []),
    { label: 'Copy path', icon: Copy, run: () => void copyText(paths.join('\n')) },
    ...(entry.folder && !places.isPinned(path)
      ? [{ label: 'Pin to Places', icon: Pin, run: () => places.pin(path) }]
      : []),
    ...(writes
      ? [
          DIVIDER,
          {
            label: 'Move to Trash',
            icon: Trash2,
            hint: shortcuts.hint('tree.delete'),
            danger: true,
            run: () => void trash(view, paths),
          },
          ...(outside
            ? [
                {
                  label: 'Delete for good',
                  icon: TRASH_X,
                  hint: shortcuts.hint('explorer.delete'),
                  danger: true,
                  run: () => void removeForGood(view, paths),
                },
              ]
            : []),
        ]
      : []),
  ]
}
export function roomMenu(view: ExplorerView): MenuEntry[] {
  const writes = changeable(view)
  return [
    ...(writes
      ? [
          {
            label: 'New folder',
            icon: FolderPlus,
            hint: shortcuts.hint('explorer.new-folder'),
            run: () => void newFolder(view),
          },
          ...(fileClipboard.paths.length
            ? [
                {
                  label: 'Paste',
                  icon: ClipboardPaste,
                  hint: shortcuts.hint('fixed.paste'),
                  run: () => void paste(view),
                },
              ]
            : []),
          DIVIDER,
        ]
      : []),
    {
      label: 'Hidden files',
      icon: Eye,
      hint: shortcuts.hint('explorer.hidden'),
      checked: explorerPrefs.hidden,
      run: () => explorerPrefs.toggleHidden(),
    },
  ]
}
function sortKeysOf(view: ExplorerView): { key: SortKey; label: string; icon: IconNode }[] {
  return [
    { key: 'name', label: 'Name', icon: ArrowDownAZ },
    { key: 'modified', label: 'Modified', icon: Clock },
    { key: 'created', label: 'Created', icon: CalendarPlus },
    { key: 'size', label: 'Size', icon: Ruler },
    { key: 'kind', label: 'Kind', icon: Shapes },
    ...(view.search ? [{ key: 'folder' as const, label: 'Folder', icon: Folder }] : []),
  ]
}
export function sortMenu(view: ExplorerView): MenuEntry[] {
  const { key, down } = view.sort
  return [
    ...sortKeysOf(view).map((one) => ({
      label: one.label,
      icon: one.icon,
      checked: key === one.key,
      run: () => explorerPrefs.sortOn(one.key),
    })),
    DIVIDER,
    { label: 'Ascending', icon: ArrowUpNarrowWide, checked: !down, run: () => explorerPrefs.sortTurned(false) },
    { label: 'Descending', icon: ArrowDownWideNarrow, checked: down, run: () => explorerPrefs.sortTurned(true) },
  ]
}
