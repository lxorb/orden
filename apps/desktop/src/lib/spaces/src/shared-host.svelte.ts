import FilePlus from 'lucide/dist/esm/icons/file-plus.mjs'
import SquareArrowOutUpRight from 'lucide/dist/esm/icons/square-arrow-out-up-right.mjs'
import type { Entry } from '@orden/contracts'
import type { SharedItem } from '../../accounts/src/api'
import type { TreeHost, TreeLook } from '../../tree/src/api'
import { sharedWithYou } from '../../sharing/src/api'
import { menu, type MenuEntry } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'
import { noteAt, type SharedEntries } from './shared-entries'

export class SharedHost implements TreeHost {
  readonly own = false
  readonly selection: readonly string[] = []
  private opened = $state<string[]>([])
  private shut = $state<string[]>([])
  constructor(
    private readonly item: () => SharedItem | null,
    private readonly entries: () => SharedEntries | null,
    private readonly every = false,
    private readonly chosen: () => void = () => undefined,
  ) {}
  get root(): string | undefined {
    return this.entries()?.top.path
  }
  get active(): string | null {
    const id = workspace.active?.note.shared
    return id ? (this.entries()?.paths.get(id) ?? null) : null
  }
  isExpanded(path: string): boolean {
    if (this.shut.includes(path)) return false
    if (this.every || this.opened.includes(path) || path === this.entries()?.shared) return true
    return this.active?.startsWith(`${path}/`) ?? false
  }
  toggleFolder(path: string) {
    const now = this.isExpanded(path)
    this.opened = now ? this.opened.filter((one) => one !== path) : [...this.opened, path]
    this.shut = now ? [...this.shut, path] : this.shut.filter((one) => one !== path)
  }
  openRow(path: string) {
    const item = this.item()
    const entries = this.entries()
    const note = entries ? noteAt(entries, path) : null
    if (!item || !note) {
      if (entries?.folders.has(path)) this.toggleFolder(path)
      return
    }
    this.chosen()
    if (note.id === item.id) return sharedWithYou.open(item)
    return sharedWithYou.openBelow(item, note, (name, bytes, mime) => workspace.keepFile(name, bytes, mime))
  }
  rootHolding(): string | null {
    return this.root ?? null
  }
  listAt(): number | null {
    return null
  }
  setListAt = () => undefined
  showMenu(event: MouseEvent, entry: Entry, title: string) {
    const item = this.item()
    const entries = this.entries()
    const items: MenuEntry[] = []
    if (entries && noteAt(entries, entry.path)) {
      items.push({ label: 'Open', icon: SquareArrowOutUpRight, run: () => void this.openRow(entry.path) })
    }
    if (item && entry.path === entries?.shared && sharedWithYou.mayMake(item)) {
      items.push({ label: 'New note', icon: FilePlus, run: () => void sharedWithYou.makeNote(item) })
    }
    if (items.length) menu.show(event, items, { title })
  }
  look(path: string): TreeLook | null {
    return this.entries()?.looks.get(path) ?? null
  }
  isSelected(): boolean {
    return false
  }
  select = () => undefined
  toggleSelect = () => undefined
  selectRange = () => undefined
  extendSelection = () => undefined
  clearSelection = () => undefined
}
