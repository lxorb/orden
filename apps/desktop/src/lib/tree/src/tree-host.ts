import type { Entry, OpenHow } from '@orden/contracts'

export interface TreeHost {
  readonly own: boolean
  readonly root: string | undefined
  readonly active: string | null
  readonly selection: readonly string[]
  isExpanded(path: string): boolean
  toggleFolder(path: string): void
  openRow(path: string, how?: OpenHow): unknown
  rootHolding(path: string): string | null
  listAt(root: string): number | null
  setListAt(root: string, top: number): void
  showMenu(event: MouseEvent, entry: Entry, title: string): void
  isSelected(path: string): boolean
  select(path: string): void
  toggleSelect(path: string): void
  selectRange(path: string): void
  extendSelection(from: string, to: string): void
  clearSelection(): void
}
