import { webPages } from '@orden/contracts'
import { dropTarget, targetFor } from '../../tree/src/api'
import { dur, samePath } from '../../platform/src/api'
import { type Dropped, type Place, placeAt, workspace } from '../../workspace/src/api'
import { isUnsaved, type Tab } from '../../documents/src/api'
import { canWriteAt, mayCarryBetween } from '../../sharing/src/api'
import type { Bounds } from './layout'
import { landingAt, type TabDrag } from './drag.svelte'
import { droppedOnBookmarks, overBookmarks } from './bookmark-drop'
import { droppedOnChat } from './chat-drop'
import { droppedOnSpace, overSpaces } from './space-drop'

export { default as Chip } from './TabChip.svelte'

export function follow(drag: TabDrag, paneId: string) {
  const tabId = drag.tabId
  if (!tabId) return
  const where = drag.out ? landingAt(drag.pointer.x, drag.pointer.y, tabId, paneId) : null
  workspace.panes.land(where)
  overList(tabId, drag.out && !where ? drag.pointer : null)
  const carried = drag.out ? tabId : null
  if ((workspace.panes.dragging?.tabId ?? null) !== carried) {
    workspace.panes.dragging = carried ? { tabId: carried } : null
    if (carried) void webPages().shoot(carried)
  }
}
const folderAt = ({ row, rest, root }: Place) => (row ? targetFor(row.path, row.folder) : rest ? (root ?? null) : null)
function theirs(tab: Tab): boolean {
  if (tab.path === null) return tab.note.shared !== null
  const here = workspace.activeSpace?.root
  const from = workspace.rootHolding(tab.path)
  return (
    here !== undefined &&
    from !== null &&
    !samePath(from, here) &&
    (!canWriteAt(tab.path) || !mayCarryBetween(from, here))
  )
}
function filed(tabId: string) {
  const tab = workspace.tabs.find((one) => one.id === tabId)
  return tab && (isUnsaved(tab.note) || theirs(tab)) ? tab : null
}
export function overList(tabId: string, point: { x: number; y: number } | null): void {
  const place = point && placeAt(point)
  overSpaces({ tab: tabId }, point)
  overBookmarks(tabId, place)
  const folder = place && filed(tabId) ? folderAt(place) : null
  if (folder !== null) dropTarget.over(folder)
  else if (dropTarget.folder !== null) dropTarget.clear()
}
function gone({ row, root }: Place): boolean {
  return row !== null && samePath(workspace.rootHolding(row.path), root) && !workspace.entryAt(row.path)
}
export function droppedOnList(tabId: string, place: Dropped): void {
  dropTarget.clear()
  if (droppedOnSpace({ tab: tabId }, place) || droppedOnBookmarks(tabId, place) || droppedOnChat(tabId, place)) return
  const folder = folderAt(place)
  const tab = filed(tabId)
  if (folder === null || !tab || gone(place)) return
  if (isUnsaved(tab.note)) void workspace.save(tab, folder)
  else void workspace.copyOwn(tab.note, folder)
}
const easeOut = () => getComputedStyle(document.documentElement).getPropertyValue('--ease-out').trim() || 'ease-out'
export function flyHome(
  find: () => readonly [HTMLElement | null | undefined, Bounds | undefined],
  from: { left: number; top: number },
  top: number,
) {
  requestAnimationFrame(() => {
    const [node, box] = find()
    if (!node || !box) return
    const rect = node.getBoundingClientRect()
    const x = box.x
    node.animate(
      [
        { transform: `translate(${x + from.left - rect.left}px, ${from.top - top - rect.top}px)` },
        { transform: `translate(${x}px, 0)` },
      ],
      { duration: dur(210), easing: easeOut() },
    )
  })
}
