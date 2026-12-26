import { tabOverview, workspace } from './workspace.svelte'
import { focusEditor } from './focus'
import { IN_A_PAGE } from '../../platform/src/api'
import { paneAround, type Toward } from '../../panes/src/api'

export function movePane(toward: Toward): void {
  if (workspace.panes.focusToward(toward)) focusEditor()
}
export function keyboardStays(leaving: string): boolean {
  if (document.documentElement.hasAttribute(IN_A_PAGE)) return true
  const at = document.activeElement
  if (!(at instanceof HTMLElement) || at === document.body) return false
  if (paneAround(at)?.id !== leaving) return true
  return at.isContentEditable || at.closest('input, textarea, select, [contenteditable="true"]') !== null
}
let following = false
export function followPointer(): void {
  if (following) return
  following = true
  addEventListener('pointermove', (event) => followed(event), { capture: true, passive: true })
}
function followed(event: PointerEvent) {
  if (!workspace.device.paneFollowsPointer) return
  if (event.pointerType === 'touch' || event.buttons !== 0) return
  if (workspace.panes.count < 2 || workspace.panes.dragging || tabOverview.open) return
  const id = event.target instanceof Element ? paneAround(event.target)?.id : undefined
  const leaving = workspace.panes.focusedId
  if (!id || id === leaving) return
  if (keyboardStays(leaving)) {
    workspace.panes.pointAt(id)
    return
  }
  workspace.focusPane(id)
  focusEditor()
}
