import { untilLoaded } from '@orden/contracts'
import type { Bookmark } from '@orden/contracts'
import { essentials, workspace } from '../../workspace/src/api'

let hands: Awaited<ReturnType<typeof essentials>> | null = null
void untilLoaded(essentials).then((one) => (hands = one))
const ATTRIBUTE = 'data-bookmark-drop'
const tabOf = (tabId: string) => workspace.tabs.find((one) => one.id === tabId)
function markOf(tabId: string): Bookmark | null {
  const path = tabOf(tabId)?.path
  return path ? workspace.bookmarks.forEntry({ path, is_dir: false }) : null
}
function unsaved(tabId: string) {
  const tab = tabOf(tabId)
  return tab && hands?.keepable(tab) ? tab : null
}
export function overBookmarks(tabId: string, point: { x: number; y: number } | null): void {
  const under = point ? document.elementFromPoint(point.x, point.y) : null
  const zone = under?.closest<HTMLElement>(`[${ATTRIBUTE}]`)
  const landing = hands?.landing
  if (!landing) return
  if (!point || !zone || !(markOf(tabId) || unsaved(tabId))) {
    landing.clear()
    return
  }
  if (!landing.near(zone, point.x, point.y)) landing.over(workspace.bookmarks.list.length, false)
}
export function droppedOnBookmarks(tabId: string): boolean {
  if (!hands) return false
  const { landing, place, keepUnsaved } = hands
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
