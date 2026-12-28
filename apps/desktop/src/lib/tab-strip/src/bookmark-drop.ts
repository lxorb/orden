import type { Bookmark } from '@orden/contracts'
import { type Dropped, type Place, workspace } from '../../workspace/src/api'
import { aim, keepable, keepUnsaved, landedBeside, landing, place } from '../../workspace/src/late'

const tabOf = (tabId: string) => workspace.tabs.find((one) => one.id === tabId)
function markOf(tabId: string): Bookmark | null {
  const path = tabOf(tabId)?.path
  return path ? workspace.bookmarks.forEntry({ path, is_dir: false }) : null
}
function unsaved(tabId: string) {
  const tab = tabOf(tabId)
  return tab && keepable(tab) ? tab : null
}
export function overBookmarks(tabId: string, over: Place | null): void {
  if (over?.kept?.inGrid && (markOf(tabId) || unsaved(tabId))) aim(over.kept, null)
  else landing.clear()
}
export function droppedOnBookmarks(tabId: string, { kept }: Dropped): boolean {
  const mark = markOf(tabId)
  const tab = mark ? null : unsaved(tabId)
  const to = kept?.inGrid ? landedBeside(kept, null) : null
  if (!to || (!mark && !tab)) return false
  const at = to.after ? to.at + 1 : to.at
  if (mark) place([mark], at)
  else if (tab) void keepUnsaved(tab, at)
  return true
}
