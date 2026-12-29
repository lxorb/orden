import { door } from '@orden/markdown/door'
import type { ExtensionsShown, Gaps, PopupSaid } from '../../crate/src/api'
import { amend, stored, invoke, isDesktop } from '../../platform/src/api'

export type Extension = ExtensionsShown
interface Asking {
  link: string
  name: string
  gaps: Gaps
}
export const GAP_WORDS: Record<string, string> = {
  blocking: 'It can’t block or change what pages load.',
  containers: 'Its containers are its own: tabs don’t open in them.',
  sidebar: 'Its sidebar opens as a tab.',
  hiddenTabs: 'Tabs it hides stay in the tab bar.',
}
export const NOT_WORKING = 'Not working'
export function runs(one: Extension): boolean {
  return one.cannotRun === null
}
export function pinnedOf(list: readonly Extension[]): Extension[] {
  return list.filter((one) => one.enabled && one.action && one.pinned && runs(one))
}
export const UPDATE_EVERY = 5 * 60 * 60 * 1000
const LOOKED = 'orden.extensions.looked'
export function updateDue(last: number | null, now: number): boolean {
  return last === null || now - last >= UPDATE_EVERY || now < last
}
export interface Popped {
  id: string
  tab: string
}
interface PopupRect {
  x: number
  y: number
  width: number
  height: number
}
function saidBy(error: unknown): string {
  return typeof error === 'string' ? error : error instanceof Error ? error.message : 'that did not work'
}
class Extensions {
  list = $state.raw<Extension[]>([])
  installing = $state<string | null>(null)
  failed = $state<string | null>(null)
  shownIn = $state<string | null>(null)
  asking = $state.raw<Asking | null>(null)
  popped = $state.raw<Popped | null>(null)
  private asked = 0
  private moves = 0
  private moving: Promise<unknown> = Promise.resolve()
  private readonly problems = new Set<string>()
  private readonly hearing = door(async () => {
    const { hearHere } = await import('../../windows/src/api')
    await hearHere('orden://extensions', () => void this.load())
  })
  readonly start = door(async () => {
    if (!isDesktop) return
    await this.hearing()
    await this.load()
    this.lookForUpdates()
  })
  async load(): Promise<void> {
    const mine = ++this.asked
    let said: Extension[] | null
    for (;;) {
      const moves = this.moves
      said = await invoke('extensions_list').catch(() => null)
      if (mine !== this.asked) return
      if (moves === this.moves) break
      await this.moving
      if (mine !== this.asked) return
    }
    if (!said) return
    this.list = said
    this.problems.clear()
  }
  installFrom(tab: string, link: string): Promise<boolean> {
    this.shownIn = tab
    return this.install(link)
  }
  async install(link: string, anyway = false): Promise<boolean> {
    this.installing = link
    this.failed = null
    this.asking = null
    try {
      const answer = await invoke('extensions_install', { link, anyway })
      if ('asks' in answer) {
        this.asking = { link, name: answer.name, gaps: answer.asks }
        return false
      }
      await this.load()
      return true
    } catch (error) {
      this.failed = saidBy(error)
      return false
    } finally {
      if (this.installing === link) this.installing = null
    }
  }
  async enable(id: string, enabled: boolean): Promise<void> {
    this.change(id, { enabled })
    await this.moved(invoke('extensions_set', { id, enabled }))
  }
  async pin(id: string, pinned: boolean): Promise<void> {
    this.change(id, { pinned })
    await this.moved(invoke('extensions_set', { id, pinned }))
  }
  async remove(id: string): Promise<void> {
    if (this.popped?.id === id) this.close()
    this.list = this.list.filter((one) => one.id !== id)
    this.failed = null
    const removing = invoke('extensions_remove', { id })
    void removing.catch((error: unknown) => (this.failed = saidBy(error)))
    await this.moved(removing)
  }
  async press(one: Extension, tab: string): Promise<string | null> {
    try {
      if (one.action && (await invoke('extension_press', { id: one.id, tab }))) return null
    } catch (error) {
      this.change(one.id, { problem: saidBy(error) })
      return null
    }
    return this.optionsOf(one.id)
  }
  async command(id: string, tab: string, command: string): Promise<void> {
    await invoke('extension_press', { id, tab, command }).catch((error: unknown) =>
      this.change(id, { problem: saidBy(error) }),
    )
  }
  async optionsOf(id: string): Promise<string | null> {
    return invoke('extensions_page', { id, options: true }).catch(() => null)
  }
  async named(url: string): Promise<string | null> {
    const said = await invoke('extensions_named', { link: url }).catch(() => null)
    return said ? said[1] : null
  }
  open(id: string, tab: string): void {
    const one = this.list.find((each) => each.id === id)
    if (one && !runs(one)) return
    this.pop(this.popped?.id === id && this.popped.tab === tab ? null : { id, tab })
  }
  close(which?: Popped): void {
    if (!which || this.popped === which) this.pop(null)
  }
  heardPopup(popped: Popped, one: PopupSaid): { width: number; height: number } | null {
    if (one.kind === 'size') return { width: one.width, height: one.height }
    this.close(popped)
    if (one.kind === 'failed') {
      this.change(popped.id, { problem: one.problem })
      void this.load()
    }
    return null
  }
  private pop(next: Popped | null) {
    if (this.popped) void invoke('extension_popup_close').catch(() => undefined)
    this.popped = next
  }
  async build(popped: Popped, at: () => PopupRect | null): Promise<string | null> {
    const rect = at()
    if (this.popped !== popped || !rect) return null
    try {
      const asked = { id: popped.id, tab: popped.tab, rect }
      const label = (await invoke('extension_popup_open', asked)) ?? null
      if (this.popped !== popped) return null
      if (!at()) {
        if (label) await invoke('extension_popup_close', { label }).catch(() => undefined)
        return null
      }
      if (this.problems.delete(popped.id)) this.change(popped.id, { problem: null })
      return label
    } catch (error) {
      if (this.popped !== popped) return null
      const why = typeof error === 'string' && error ? error : 'that popup could not be opened'
      this.problems.add(popped.id)
      this.change(popped.id, { problem: why })
      this.close(popped)
      return null
    }
  }
  private async moved(sent: Promise<unknown>): Promise<void> {
    this.moves++
    const settled = sent.then(
      () => true,
      () => false,
    )
    this.moving = Promise.all([this.moving, settled]).then(() => undefined)
    if (!(await settled)) await this.load()
  }
  private change(id: string, fields: Partial<Extension>) {
    this.list = this.list.map((one) => (one.id === id ? { ...one, ...fields } : one))
  }
  private lookForUpdates() {
    const last = stored(LOOKED)
    if (!updateDue(typeof last === 'number' ? last : null, Date.now())) return
    setTimeout(() => {
      amend(LOOKED, () => Date.now())
      void invoke('extensions_update')
        .then((moved) => (moved > 0 ? this.load() : undefined))
        .catch(() => undefined)
    }, 60_000)
  }
}
export const extensions = new Extensions()
