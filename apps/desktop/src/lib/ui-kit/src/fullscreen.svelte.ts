import { whenQuiet, currentWindow, isDesktop, platform } from '../../platform/src/api'

function whenScreenGivenBack(given: () => void): () => void {
  if (typeof document === 'undefined' || !document.fullscreenElement) return () => undefined
  const heard = () => {
    if (document.fullscreenElement) return
    stop()
    given()
  }
  const stop = () => document.removeEventListener('fullscreenchange', heard)
  document.addEventListener('fullscreenchange', heard)
  return stop
}
interface Panes {
  fills: string | null
  readonly focusedId: string
  readonly focused: { readonly activeTabId: string | null }
}
export const IDLE = 2600
const FIELDS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])
export interface KeyHolder {
  readonly tagName?: string
  closest?(selector: string): unknown
  checkVisibility?(options?: object): boolean
}
export const holdsKeys = (at: KeyHolder) =>
  at.checkVisibility?.({ visibilityProperty: true }) !== false && !at.closest?.('[inert],[hidden]')
export function escapeLeaves(spent: boolean, holder: KeyHolder | null): boolean {
  if (holder && !holdsKeys(holder)) return true
  return !spent && !FIELDS.has(holder?.tagName ?? '')
}
const STIR = 400
const keepsChrome = () => isDesktop && platform() === 'macos'
class FullScreen {
  on = $state(false)
  idle = $state(false)
  private readonly fading = whenQuiet(() => (this.idle = true), IDLE)
  private stirred = 0
  private panes: Panes | null = null
  private filledBefore: string | null = null
  private unheard: (() => void) | null = null
  get hides() {
    return this.on && !keepsChrome()
  }
  async toggle(panes: Panes) {
    if (keepsChrome()) await this.turnWindow()
    else if (this.on) await this.leave()
    else await this.enter(panes)
  }
  async enter(panes: Panes) {
    if (this.on || panes.focused.activeTabId === null) return
    this.on = true
    this.panes = panes
    this.filledBefore = panes.fills
    panes.fills = panes.focusedId
    this.wake()
    await this.window(true)
  }
  async leave() {
    if (!this.on) return
    this.on = false
    this.idle = false
    this.fading.cancel()
    const panes = this.panes
    if (panes) panes.fills = this.filledBefore === panes.focusedId ? this.filledBefore : null
    this.panes = null
    this.filledBefore = null
    this.unheard?.()
    this.unheard = null
    await this.window(false)
  }
  windowIs(on: boolean) {
    if (keepsChrome()) this.on = on
  }
  stir(now: number = Date.now()) {
    if (!this.hides || (!this.idle && now - this.stirred < STIR)) return
    this.stirred = now
    this.wake()
  }
  follow() {
    const panes = this.panes
    if (!this.on || !panes) return
    if (panes.focused.activeTabId === null) void this.leave()
    else if (panes.fills !== panes.focusedId) panes.fills = panes.focusedId
  }
  private wake() {
    this.idle = false
    this.fading()
  }
  private async turnWindow() {
    try {
      const window = await currentWindow()
      const on = !(await window.isFullscreen())
      await window.setFullscreen(on)
      this.on = on
    } catch {
      // The window stays as it was, and so does the bar.
    }
  }
  private async window(on: boolean) {
    try {
      const window = await currentWindow()
      await window.setFullscreen(on)
      if (on && this.on) this.unheard = whenScreenGivenBack(() => void this.leave())
    } catch {
      // Nothing to say to the reader: the document is full screen either way.
    }
  }
}
export const fullscreen = new FullScreen()
