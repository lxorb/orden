import { onceLoaded, pressLoaded, registerCommand, type TabKind, tabKindLoaded } from '@orden/contracts'
import { held } from '../../ui-kit/src/api'
import { closeWindow, isDesktop, platform } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { picks } from './drag.svelte'

const active = () => workspace.activeTabId ?? ''
const picked = () => (picks.loaded?.chosen.of(workspace.panes.focusedId) ?? []).map((one) => one.id)
function close(): void {
  const many = picked()
  if (many.length) void workspace.closeMany(many)
  else if (workspace.activeTabId || workspace.tabs.length || !isDesktop || platform() !== 'macos')
    void workspace.closeActive()
  else void closeWindow()
}
registerCommand('app.close', () => Promise.resolve(close))
registerCommand('app.duplicate-tab', async () => {
  const { duplicateTab } = await import('./ops')
  return () => {
    const many = picked()
    for (const id of many.length ? many : [active()]) duplicateTab(id)
  }
})
registerCommand('pane.move-tab', async () => {
  const { moveToOtherPane } = await import('./ops')
  return () => {
    const many = picked()
    if (many.length) picks.loaded?.moveManyToOtherPane(many)
    else moveToOtherPane(active())
  }
})
const tabMenu = onceLoaded(() => import('./menu'))
export const tabMenus = async (kind?: TabKind) => {
  const [menus] = await Promise.all([pressLoaded(tabMenu), kind && tabKindLoaded(kind)])
  return menus
}
export const stripMenus = onceLoaded(() => import('./strip-menu'))
export const tabClosing = () => import('./closing.svelte')
export const tabNameField = held(() => import('./TabNameField.svelte'))
export const tabCarrying = () => import('./carrying')
export const essentialDropping = onceLoaded(() => import('./essential-drop'))
export const tabOps = onceLoaded(() => import('./ops'))
export const tabPicking = () => import('./picking.svelte')
export const hoverCards = () => import('./hover-card.svelte')
export const tabLetters = () => import('./letters.svelte')
export const tabNumbers = () => import('./numbers.svelte')
export const tabUnloading = onceLoaded(() => import('./unloading.svelte'))
export const tabToSpace = onceLoaded(() => import('./to-space'))
export const spaceDropping = () => import('./space-drop')
