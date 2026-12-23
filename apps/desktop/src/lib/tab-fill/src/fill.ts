import { workspace } from '../../workspace/src/api'
import { fullscreen, viewport } from '../../ui-kit/src/api'
import { chromeGoes, chromeStays } from './chrome'
import { mayFill } from './rules'

let going = false
export async function toggleFill(tabId?: string): Promise<void> {
  if (fullscreen.hides) await fullscreen.leave()
  else if (workspace.panes.fills === null) return fill(tabId)
  unfill()
}
async function fill(tabId?: string): Promise<void> {
  if (going || workspace.panes.fills !== null) return
  if (tabId !== undefined && tabId !== workspace.activeTabId) workspace.activate(tabId)
  const pane = workspace.panes.focusedId
  if (!mayFill(workspace.panes.focused.activeTabId, viewport.touch)) return
  going = true
  try {
    await chromeGoes()
  } finally {
    going = false
  }
  if (workspace.panes.focusedId !== pane || !mayFill(workspace.panes.focused.activeTabId, viewport.touch)) {
    chromeStays()
    return
  }
  workspace.panes.fills = pane
}
export function unfill(): void {
  workspace.panes.fills = null
}
