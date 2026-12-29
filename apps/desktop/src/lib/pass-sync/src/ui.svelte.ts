import { type Flag, report } from '@orden/pass/monitor'
import type { Content, Item } from '@orden/pass/types'
import { reloading } from '../../ui-kit/src/api'
import type { Tab } from '../../documents/src/api'
import type { Picked } from './attachments'
import type { Scope } from './list'
import { newId } from './rows'
import { mayEdit, mayEditItem } from './share-rules'
import { pass, type Sealer } from './store.svelte'
import { sure } from './sure'
import { type Page, type PassView, type SettingsTab, viewIn, writeView } from './view'

export type Column = 'side' | 'list' | 'item'
interface Written {
  content: Content
  vault: string
  folder: string | null
}
export interface Editing extends Written {
  id: string
  fresh?: true
  typed?: Written & { adding: Picked[]; removing: string[] }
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
type Draft = Promise<Uint8Array<ArrayBuffer>[]>
function sealedDraft(editing: Editing | null, seal: Sealer): Draft {
  const text = JSON.stringify(editing, (_, value: unknown) => (value instanceof Uint8Array ? undefined : value))
  return Promise.all([text, ...(editing?.typed?.adding ?? []).map((one) => one.bytes)].map(seal))
}
async function openedDraft(draft: Draft): Promise<Editing> {
  const [text = new Uint8Array(), ...files] = await Promise.all((await draft).map((one) => pass.unsealed(one)))
  const editing = JSON.parse(new TextDecoder().decode(text)) as Editing
  editing.typed?.adding.forEach((one, at) => (one.bytes = files[at] ?? new Uint8Array()))
  return editing
}
let leftBehind = $state.raw<readonly Draft[]>([])
reloading.holds(() => leftBehind.length > 0)
const TYPED_IN: readonly (NonNullable<PassSheet>['kind'] | undefined)[] = ['vault', 'share', 'link']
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
  readonly report = $derived(report(pass.items, this.compromised))
  searchField: HTMLInputElement | null = null
  asTyped: () => Editing | null = () => this.editing
  sealing: Sealer | null = null
  private sealed: Draft | null = null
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
  asked<K extends NonNullable<PassSheet>['kind']>(kind: K): Extract<PassSheet, { kind: K }> | null {
    return this.sheet?.kind === kind ? (this.sheet as Extract<PassSheet, { kind: K }>) : null
  }
  readonly close = (): void => {
    this.sheet = null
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
      const agreed = await sure({
        title: 'Discard your changes?',
        confirmLabel: 'Discard',
      })
      if (!agreed) return false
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
  async leaveFlag(): Promise<void> {
    if (await this.leave()) this.flag = null
  }
  async toList(): Promise<void> {
    if (await this.leave()) this.column = 'list'
  }
  async newItem(content: Content): Promise<void> {
    if (!(await this.leave())) return
    this.flag = null
    const { scope } = this.view
    const shown = scope.kind === 'vault' ? scope : { vault: null, folder: null }
    const vault = pass.vaultForNew(shown.vault) ?? pass.vaults.find(mayEdit)?.id ?? ''
    const folder = vault === shown.vault ? shown.folder : null
    this.begin({ id: newId(), fresh: true, content, vault, folder })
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
    if (this.flag === null) this.show({ page: 'items' })
  }
  get waiting(): boolean {
    return leftBehind.length > 0
  }
  gone(): void {
    this.locked()
    if (this.sealed) leftBehind = [...leftBehind, this.sealed]
  }
  locked(): void {
    if (this.editing && this.dirty) {
      this.sealed = this.sealing && sealedDraft(this.asTyped(), this.sealing)
      this.sealedOf = new WeakRef(this.editing)
    }
    this.sealing = null
    this.asTyped = () => this.editing
    this.editing = null
    this.dirty = false
    if (!TYPED_IN.includes(this.sheet?.kind)) this.sheet = null
    this.picked = null
  }
  unlocked(waiting: boolean): void {
    this.opening = this.reopened(waiting)
  }
  private async reopened(waiting: boolean): Promise<void> {
    if (waiting && !this.editing && !this.sealed) {
      this.sealed = leftBehind.at(-1) ?? null
      leftBehind = leftBehind.slice(0, -1)
    }
    const { sealed } = this
    if (!sealed) return
    const editing = await openedDraft(sealed).catch(() => null)
    if (this.sealed !== sealed || pass.state !== 'open') return
    if (editing) this.begin(editing)
    this.sealed = null
  }
  edited(item: Item | null, from = this.editing): void {
    if (from !== this.editing) {
      if (from !== this.sealedOf?.deref()) return
      leftBehind = leftBehind.filter((one) => one !== this.sealed)
      this.sealed = null
      return
    }
    this.editing = null
    this.dirty = false
    if (item) this.show({ item: item.id })
  }
}
