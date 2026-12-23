import { pressLoaded } from '@orden/contracts'
import FilePlus from 'lucide/dist/esm/icons/file-plus.mjs'
import SquareArrowOutUpRight from 'lucide/dist/esm/icons/square-arrow-out-up-right.mjs'
import type { Entry } from '@orden/contracts'
import type { SharedItem } from '../../accounts/src/api'
import type { TreeHost, TreeLook } from '../../tree/src/api'
import { sharedWithYou } from '../../sharing/src/api'
import { menu, type MenuEntry } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'
import { noteAt, sharedEntries } from './shared-entries'

const inFront = () => workspace.active?.note.shared ?? null
export class SharedHost implements TreeHost {
  readonly own = false
  readonly selection: readonly string[] = []
  private readonly every: boolean
  private readonly chosen: () => void
  private readonly about: () => string | null
  readonly item: SharedItem | null = $derived.by(() => {
    const id = this.about()
    return id ? sharedWithYou.rootOf(id) : null
  })
  readonly entries = $derived.by(() => {
    const tree = this.item && sharedWithYou.trees[this.item.id]
    return this.item && tree ? sharedEntries(this.item, tree) : null
  })
  private opened = $state<string[]>([])
  private shut = $state<string[]>([])
  constructor({
    about = inFront,
    every = false,
    chosen = () => undefined,
  }: { about?: () => string | null; every?: boolean; chosen?: () => void } = {}) {
    this.about = about
    this.every = every
    this.chosen = chosen
  }
  get root(): string | undefined {
    return this.entries?.top.path
  }
  get active(): string | null {
    return this.entries?.paths.get(inFront() ?? '') ?? null
  }
  isExpanded(path: string): boolean {
    if (this.shut.includes(path)) return false
    if (this.every || this.opened.includes(path) || path === this.entries?.shared) return true
    return this.active?.startsWith(`${path}/`) ?? false
  }
  toggleFolder(path: string) {
    const now = this.isExpanded(path)
    this.opened = now ? this.opened.filter((one) => one !== path) : [...this.opened, path]
    this.shut = now ? [...this.shut, path] : this.shut.filter((one) => one !== path)
  }
  openRow(path: string) {
    const { item, entries } = this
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
    const { item, entries } = this
    const items: MenuEntry[] = []
    if (entries && noteAt(entries, entry.path)) {
      items.push({ label: 'Open', icon: SquareArrowOutUpRight, run: () => void this.openRow(entry.path) })
    }
    if (item && entry.path === entries?.shared && sharedWithYou.mayMake(item)) {
      items.push({ label: 'New note', icon: FilePlus, run: () => void pressLoaded(() => sharedWithYou.makeNote(item)) })
    }
    if (items.length) menu.show(event, items, { title })
  }
  look(path: string): TreeLook | null {
    return this.entries?.looks.get(path) ?? null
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
