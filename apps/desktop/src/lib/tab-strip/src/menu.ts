import ArrowLeft from 'lucide/dist/esm/icons/arrow-left.mjs'
import ArrowLeftRight from 'lucide/dist/esm/icons/arrow-left-right.mjs'
import BookOpen from 'lucide/dist/esm/icons/book-open.mjs'
import Columns2 from 'lucide/dist/esm/icons/columns-2.mjs'
import CopyPlus from 'lucide/dist/esm/icons/copy-plus.mjs'
import Locate from 'lucide/dist/esm/icons/locate.mjs'
import Maximize2 from 'lucide/dist/esm/icons/maximize-2.mjs'
import Minimize2 from 'lucide/dist/esm/icons/minimize-2.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Pin from 'lucide/dist/esm/icons/pin.mjs'
import Play from 'lucide/dist/esm/icons/play.mjs'
import RotateCcw from 'lucide/dist/esm/icons/rotate-ccw.mjs'
import Rows2 from 'lucide/dist/esm/icons/rows-2.mjs'
import Save from 'lucide/dist/esm/icons/save.mjs'
import Square from 'lucide/dist/esm/icons/square.mjs'
import SquarePen from 'lucide/dist/esm/icons/square-pen.mjs'
import X from 'lucide/dist/esm/icons/x.mjs'
import type { IconNode } from 'lucide'
import { tabKindParts } from '@orden/contracts'
import { isChatTarget } from '@orden/markdown/links'
import { agentMarks } from '../../workspace/src/api'
import { DIVIDER, fullscreen, type MenuEntry, viewport } from '../../ui-kit/src/api'
import { awayEntries, bookmarkAll, shareEntry, stackEntries, webDataEntry } from '../../row-menu/src/api'
import { runEntry, shortcuts } from '../../shortcuts/src/api'
import { shownName, nameOf, withinSpace } from '../../platform/src/api'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import { chatsShownIn } from '../../gates/src/api'
import { protectEntries } from '../../protect-ui/src/api'
import { isUnsaved } from '../../documents/src/api'
import { askPlace } from '../../save-place/src/api'
import { duplicateTab, moveToOtherPane, renameFromTab, renamesFromTab } from './ops'
import { spaceEntry } from './to-space'
import { pickedUnloadEntries, unloadEntries } from './unloading.svelte'
import { chosen, moveManyToOtherPane } from './picking.svelte'

function movedToSpace(tabs: readonly Tab[]): MenuEntry[] {
  return viewport.touch ? spaceEntry(tabs) : []
}
function agentEntries(tab: Tab): MenuEntry[] {
  const worn = agentMarks.on[tab.id]
  const act = agentMarks.act
  if (!worn || !act) return []
  return [
    worn.stopped
      ? { label: 'Resume', icon: Play, run: () => act(tab.id, 'resume') }
      : { label: 'Stop', icon: Square, run: () => act(tab.id, 'stop') },
    DIVIDER,
  ]
}
const keyed = (label: string, icon: IconNode, id: string, run: () => void, more = {}): MenuEntry => ({
  label,
  icon,
  hint: shortcuts.hint(id),
  run,
  ...more,
})
const when = (yes: boolean, ...rows: MenuEntry[]): MenuEntry[] => (yes ? rows : [])
function keepEntry(tab: Tab): MenuEntry[] {
  return when(tab.id === workspace.previewTabId, {
    label: 'Keep open',
    icon: Pin,
    run: () => workspace.keep(tab.id),
  })
}
function fullscreenFrom(tab: Tab) {
  if (!fullscreen.on && tab.id !== workspace.activeTabId) workspace.activate(tab.id)
  runEntry('app.fullscreen', { palette: () => undefined, fullscreen: () => void fullscreen.toggle(workspace.panes) })
}
function paneEntries(tab: Tab): MenuEntry[] {
  const entries = [
    ...when(
      workspace.canSplit('row', tab.id),
      keyed('Split right', Columns2, 'pane.split-right', () => workspace.split('row', tab.id)),
    ),
    ...when(
      workspace.canSplit('column', tab.id),
      keyed('Split down', Rows2, 'pane.split-down', () => workspace.split('column', tab.id)),
    ),
    ...when(
      workspace.canMoveToOtherPane(tab.id),
      keyed('Move to other pane', ArrowLeftRight, 'pane.move-tab', () => moveToOtherPane(tab.id)),
    ),
    ...when(
      !viewport.touch,
      keyed(
        fullscreen.on ? 'Leave fullscreen' : 'Fullscreen',
        fullscreen.on ? Minimize2 : Maximize2,
        'app.fullscreen',
        () => fullscreenFrom(tab),
      ),
    ),
  ]
  return entries.length ? [...entries, DIVIDER] : []
}
function readingEntry(tab: Tab): MenuEntry[] {
  return when(
    tab.kind === 'note',
    keyed(tab.reading ? 'Leave reading' : 'Reading', tab.reading ? SquarePen : BookOpen, 'app.reading', () =>
      workspace.toggleReading(tab.id),
    ),
    DIVIDER,
  )
}
function kindEntries(tab: Tab): MenuEntry[] {
  const own = [
    ...(tabKindParts(tab.kind).menu?.(tab.id) ?? []),
    ...(tab.path === null ? [] : webDataEntry({ path: tab.path, is_dir: false })),
  ]
  return own.length ? [...own, DIVIDER] : []
}
const duplicable = (tab: Tab) => workspace.canDuplicateTab(tab) && tab.kind !== 'terminal'
function tabEntries(tab: Tab): MenuEntry[] {
  return [
    ...when(
      renamesFromTab(tab),
      keyed('Rename', Pencil, 'tabs.rename', () => renameFromTab(tab.id)),
    ),
    ...when(
      duplicable(tab),
      keyed('Duplicate', CopyPlus, 'app.duplicate-tab', () => duplicateTab(tab.id)),
    ),
    ...bookmarkAll(tab.path === null ? [] : [tab.path]),
  ]
}
function inListEntry(tab: Tab): MenuEntry[] {
  const root = workspace.activeSpace?.root
  const path = tab.path
  if (path === null || root === undefined || withinSpace(root, path) === null) return []
  const chat = tab.kind === 'channel' || isChatTarget(path)
  if (chat && !chatsShownIn(root)) return []
  const label = chat ? 'Show in Chats' : 'Show in the file list'
  return [keyed(label, Locate, 'app.reveal', () => workspace.revealNote(path))]
}
function closeEntries(close: () => void, others: number, after: () => void): MenuEntry[] {
  return [
    keyed('Close', X, 'app.close', close),
    { label: 'Close others', icon: X, disabled: others === 0, run: after },
    ...when(
      workspace.closed.any,
      keyed('Reopen closed tab', RotateCcw, 'app.reopen', () => void workspace.reopenClosed()),
    ),
  ]
}
function saveEntry(tab: Tab): MenuEntry[] {
  return when(
    isUnsaved(tab.note),
    { label: 'Save', icon: Save, hint: shortcuts.saveHint, run: () => askPlace(tab.id) },
    DIVIDER,
  )
}
function pickMenu(tabs: readonly Tab[], paneId: string): MenuEntry[] {
  const ids = tabs.map((one) => one.id)
  const last = tabs.at(-1)
  const others = workspace.tabsIn(paneId).filter((one) => !ids.includes(one.id))
  return [
    ...when(
      tabs.every(duplicable),
      keyed('Duplicate', CopyPlus, 'app.duplicate-tab', () => ids.forEach(duplicateTab)),
    ),
    ...bookmarkAll(tabs.flatMap((one) => (one.path === null ? [] : [one.path]))),
    ...movedToSpace(tabs),
    DIVIDER,
    ...pickedUnloadEntries(tabs),
    ...(last
      ? closeEntries(
          () => void workspace.closeMany(ids),
          others.length,
          () => void workspace.closeMany(others.map((one) => one.id)),
        )
      : []),
    ...when(
      workspace.canMoveToOtherPane(last?.id ?? ''),
      DIVIDER,
      keyed('Move to other pane', ArrowLeftRight, 'pane.move-tab', () => moveManyToOtherPane(ids)),
    ),
  ]
}
function pickOf(tab: Tab, paneId: string): Tab[] {
  const many = chosen.of(paneId)
  return many.some((one) => one.id === tab.id) ? many : []
}
export function tabMenuTitle(tab: Tab, paneId: string): string {
  const many = pickOf(tab, paneId).length
  return many ? (many === 1 ? '1 tab' : `${many} tabs`) : tab.shown
}
export function trailMenu(tab: Tab): MenuEntry[] {
  const { trail } = tab
  const rows = trail.slice(0, tab.at).map((path, at) => ({
    label: shownName(nameOf(path)),
    icon: ArrowLeft,
    run: () => void workspace.walk(tab.trail === trail ? at : tab.trail.lastIndexOf(path), tab.id),
  }))
  return rows.reverse()
}
export function tabMenu(tab: Tab, paneId: string): MenuEntry[] {
  const many = pickOf(tab, paneId)
  if (many.length) return pickMenu(many, paneId)
  return [
    ...agentEntries(tab),
    ...saveEntry(tab),
    ...readingEntry(tab),
    ...kindEntries(tab),
    ...tabEntries(tab),
    ...inListEntry(tab),
    ...movedToSpace([tab]),
    ...protectEntries(tab.path),
    DIVIDER,
    ...unloadEntries(tab),
    DIVIDER,
    ...closeEntries(
      () => void workspace.closeAsking(tab.id),
      workspace.closesAround(tab.id, 'others'),
      () => void workspace.closeAround(tab.id, 'others'),
    ),
    DIVIDER,
    ...shareEntry(tab.path),
    ...stackEntries(paneId),
    ...paneEntries(tab),
    ...keepEntry(tab),
    ...awayEntries(tab.path),
  ]
}
