import type { EditorView } from '@orden/editor'
import { account } from '../../accounts/src/api'
import { workspace } from '../../workspace/src/api'
import { isRecord, Kept, nameOf, padRoots } from '../../platform/src/api'

export const SCRATCHPAD = 'Scratchpad.md'
export const WIDTH = 320
export const isScratchpad = (path: string | null | undefined): boolean =>
  !!path && nameOf(path) === SCRATCHPAD && workspace.outside(path)
export const padRoot = (): string | null => padRoots.value[account.accountId ?? ''] ?? null
export function padTab(): { id: string } | null {
  return workspace.tabHere((one) => isScratchpad(one.path))
}
const inCard = () =>
  typeof document !== 'undefined' && !!document.activeElement?.closest('[data-scratchpad], [data-scratchpad-card]')
const kept = new Kept('orden:scratchpad', (saved) => {
  const { on, width } = isRecord(saved) ? saved : {}
  return { on: on === true, width: typeof width === 'number' ? width : WIDTH }
})
class Shown {
  on = $state(kept.value.on)
  width = $state(kept.value.width)
  calling = $state(false)
  view = $state.raw<EditorView | null>(null)
  from: HTMLElement | null = null
  show(take = true, keep = true): boolean {
    const tab = padTab()
    if (tab) {
      workspace.activate(tab.id)
      return false
    }
    this.calling = take
    if (keep) this.set(true)
    return true
  }
  hide(keep = true) {
    if (inCard() && this.from?.isConnected) this.from.focus({ preventScroll: true })
    this.from = null
    if (keep) this.set(false)
  }
  resize(width: number) {
    this.width = width
    kept.change((now) => ({ ...now, width }))
  }
  private set(on: boolean) {
    this.on = on
    kept.change((now) => ({ ...now, on }))
  }
}
export const shown = new Shown()
export const inSide = (): boolean => workspace.rightShows === 'scratchpad'
export function showScratchpad(take = true): void {
  if (inSide()) shown.calling = take
  else workspace.showRight('scratchpad', take)
}
export function toggleScratchpad(): void {
  if (inSide() && inCard()) workspace.closeRight()
  else showScratchpad()
}
export function closeScratchpad(): void {
  if (inSide()) workspace.closeRight()
}
export function scratchFromDrawer(): void {
  if (inSide()) {
    workspace.closeRight()
    return
  }
  workspace.closePanel()
  workspace.showRight('scratchpad')
}
