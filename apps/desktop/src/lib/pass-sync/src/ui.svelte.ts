import type { Flag } from '@orden/pass/monitor'
import type { Content, Item } from '@orden/pass/types'
import { prompt } from '../../ui-kit/src/api'
import type { Tab } from '../../documents/src/api'
import type { Scope } from './list'
import { mayEditItem } from './share-rules'
import { pass } from './store.svelte'
import { type Page, type PassView, type SettingsTab, viewIn, writeView } from './view'

export type Column = 'side' | 'list' | 'item'
interface Written {
  content: Content
  vault: string
  folder: string | null
}
export interface Editing extends Written {
  id: string | null
  typed?: Written
}
export type PassSheet =
  | { kind: 'vault'; vault: string | null }
  | { kind: 'move'; ids: string[] }
  | { kind: 'history'; item: string }
  | { kind: 'generator'; use: ((password: string) => void) | null }
  | { kind: 'share'; vault: string }
  | { kind: 'link'; item: string }
  | { kind: 'adopt' }
  | null
export class PassUi {
  view = $state.raw<PassView>(viewIn(''))
  query = $state('')
  editing = $state.raw<Editing | null>(null)
  dirty = $state(false)
  sheet = $state.raw<PassSheet>(null)
  picked = $state.raw<string[] | null>(null)
  column = $state<Column>('list')
  flag = $state<Flag | null>(null)
  flagged = $state.raw<string[]>([])
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole after each check, never changed in place
  compromised = $state.raw<ReadonlySet<string>>(new Set())
  searchField: HTMLInputElement | null = null
  asTyped: () => Editing | null = () => this.editing
  sealing: ((text: string) => Promise<string>) | null = null
  private sealed: Promise<string> | null = null
  private sealedOf: WeakRef<Editing> | null = null
  private opening: Promise<void> | null = null
  private readonly tab: Tab | null
  constructor(tab: Tab | null) {
    this.tab = tab
    this.view = viewIn(tab?.doc ?? '')
    if (this.view.item !== null) this.column = 'item'
  }
  get shownItem(): Item | null {
    const id = this.view.item
    return id === null ? null : (pass.items.find((one) => one.id === id) ?? null)
  }
  shut(sheet: PassSheet): void {
    if (this.sheet === sheet) this.sheet = null
  }
  show(change: Partial<PassView>): void {
    this.view = { ...this.view, ...change }
    this.tab?.note.replace(writeView(this.view), false)
  }
  get unsaved(): boolean {
    return this.sealed !== null || (this.editing !== null && this.dirty)
  }
  async leave(): Promise<boolean> {
    await this.opening
    if (this.sealed) return false
    if (this.unsaved) {
      const sure = await prompt.confirm({
        until: pass.opened,
        title: 'Discard your changes?',
        confirmLabel: 'Discard',
        danger: true,
      })
      if (!sure) return false
    }
    this.editing = null
    this.dirty = false
    return true
  }
  async choose(scope: Scope): Promise<void> {
    if (!(await this.leave())) return
    this.flag = null
    this.picked = null
    this.show({ scope, page: 'items', item: null })
    this.column = 'list'
  }
  async goTo(page: Page, settingsTab?: SettingsTab): Promise<void> {
    if (!(await this.leave())) return
    this.flag = null
    this.picked = null
    this.show({ page, item: null, ...(settingsTab ? { settingsTab } : {}) })
    this.column = 'list'
  }
  async openItem(id: string): Promise<void> {
    if (this.editing?.id === id) return
    if (!(await this.leave())) return
    this.show({ item: id })
    this.column = 'item'
  }
  async newItem(content: Content): Promise<void> {
    if (!(await this.leave())) return
    const { scope } = this.view
    const shown = scope.kind === 'vault' ? scope : { vault: null, folder: null }
    const vault = pass.vaultForNew(shown.vault)
    this.begin({ id: null, content, vault, folder: vault === shown.vault ? shown.folder : null })
  }
  async edit(id: string): Promise<void> {
    const item = pass.items.find((one) => one.id === id)
    if (!item || !mayEditItem(item, pass.vaults) || !(await this.leave())) return
    this.show({ item: id })
    this.begin({ id, content: structuredClone(item.content), vault: item.vault, folder: item.folder })
  }
  private begin(editing: Editing): void {
    this.editing = editing
    this.dirty = editing.typed !== undefined
    this.column = 'item'
  }
  locked(): void {
    if (this.editing && this.dirty) {
      this.sealed = this.sealing?.(JSON.stringify(this.asTyped())) ?? null
      this.sealedOf = new WeakRef(this.editing)
    }
    this.sealing = null
    this.asTyped = () => this.editing
    this.editing = null
    this.dirty = false
    this.sheet = null
    this.picked = null
  }
  unlocked(): void {
    this.opening = this.reopened()
  }
  private async reopened(): Promise<void> {
    const { sealed } = this
    const text = await sealed?.then((one) => pass.unsealed(one)).catch(() => null)
    if (!sealed || this.sealed !== sealed || pass.state !== 'open') return
    if (text) this.begin(JSON.parse(text) as Editing)
    this.sealed = null
  }
  edited(item: Item | null, from = this.editing): void {
    if (from !== this.editing) {
      if (from === this.sealedOf?.deref()) this.sealed = null
      return
    }
    this.editing = null
    this.dirty = false
    if (item) this.show({ item: item.id, page: 'items' })
    else if (this.view.item === null) this.column = 'list'
  }
  back(): void {
    if (this.column === 'item') {
      void this.leave().then((left) => {
        if (left) this.column = 'list'
      })
    } else this.column = 'side'
  }
}
