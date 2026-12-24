import type { Bookmark } from '@orden/contracts'
import { workspace } from '../../workspace/src/api'
import { keepable, keepUnsaved, landing, place } from '../../workspace/src/late'

const ATTRIBUTE = 'data-bookmark-drop'
const tabOf = (tabId: string) => workspace.tabs.find((one) => one.id === tabId)
function markOf(tabId: string): Bookmark | null {
  const path = tabOf(tabId)?.path
  return path ? workspace.bookmarks.forEntry({ path, is_dir: false }) : null
}
function unsaved(tabId: string) {
  const tab = tabOf(tabId)
  return tab && keepable(tab) ? tab : null
}
export function overBookmarks(tabId: string, point: { x: number; y: number } | null): void {
  const under = point ? document.elementFromPoint(point.x, point.y) : null
  const zone = under?.closest<HTMLElement>(`[${ATTRIBUTE}]`)
  if (!point || !zone || !(markOf(tabId) || unsaved(tabId))) {
    landing.clear()
    return
  }
  if (!landing.near(zone, point.x, point.y)) landing.over(workspace.bookmarks.list.length, false)
}
export function droppedOnBookmarks(tabId: string): boolean {
  const at = landing.at
  const after = landing.after
  landing.clear()
  const mark = markOf(tabId)
  const tab = mark ? null : unsaved(tabId)
  if (at === null || (!mark && !tab)) return false
  if (mark) place([mark], after ? at + 1 : at)
  else if (tab) void keepUnsaved(tab, after ? at + 1 : at)
  return true
}
