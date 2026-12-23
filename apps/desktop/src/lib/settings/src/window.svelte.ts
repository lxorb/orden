import type { SettingsSectionId } from '@orden/contracts'
import { connectors } from '../../accounts/src/api'
import { rootedAt } from '../../platform/src/api'
import { message, viewport } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'

const paging = () => viewport.device === 'phone'
class SettingsWindow {
  section = $state<SettingsSectionId>('general')
  listing = $state(true)
  historyOpen = $state(false)
  error = $state<string | null>(null)
  at = $state<'access' | null>(null)
  private held = $state.raw<{ id: string } | { root: string } | null>(null)
  asked = $state(0)
  paged = $state.raw<{ section: SettingsSectionId | null; search: boolean } | null>(null)
  get space(): string | null {
    const held = this.held
    if (held === null || 'root' in held) return held?.root ?? null
    return workspace.spaces.find((one) => one.id === held.id)?.root ?? null
  }
  set space(root: string | null) {
    const found = root === null ? undefined : rootedAt(workspace.spaces, root)
    this.held = root === null ? null : found ? { id: found.id } : { root }
  }
  get open(): boolean {
    return paging() ? this.paged !== null : workspace.settingsShown
  }
  set open(on: boolean) {
    if (paging()) this.paged = on ? (this.paged ?? { section: null, search: false }) : null
    else if (on) workspace.openSettings()
    else workspace.closeSettings()
  }
  show(section?: SettingsSectionId, space: string | null = null) {
    this.asked++
    this.error = null
    if (section === undefined && space === null && (paging() ? this.paged !== null : workspace.settingsTab !== null)) {
      this.open = true
      return
    }
    this.space = space
    const moved = section === 'agents' || section === 'llm'
    this.at = moved ? 'access' : null
    this.section = moved ? 'ai' : (section ?? 'general')
    this.listing = section === undefined
    connectors.freshToken = null
    if (paging()) this.paged = { section: section === undefined ? null : this.section, search: false }
    else workspace.openSettings()
  }
  page(section: SettingsSectionId) {
    this.section = section
    this.listing = false
    this.error = null
    this.paged = { section, search: this.paged?.search ?? false }
  }
  seek() {
    this.paged = { section: null, search: true }
  }
  async tried(run: () => Promise<unknown>) {
    this.error = null
    try {
      await run()
    } catch (error) {
      this.error = message(error, 'that did not work')
    }
  }
  back() {
    if (this.paged?.section) this.paged = { ...this.paged, section: null }
    else if (this.paged?.search) this.paged = { section: null, search: false }
    else this.paged = null
  }
}
export const settings = new SettingsWindow()
