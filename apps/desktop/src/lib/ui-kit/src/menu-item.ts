import type { IconNode } from 'lucide'

export interface MenuAction {
  label: string
  icon?: IconNode
  dot?: string
  tint?: string
  detail?: string
  apart?: boolean
  hint?: string | undefined
  command?: string
  checked?: boolean
  danger?: boolean
  red?: boolean
  disabled?: boolean
  keep?: boolean
  asks?: boolean
  more?: () => Promise<MenuEntry[]>
  run: () => void
}
export type MenuItem = MenuAction & ({ icon: IconNode } | { dot: string })
export const DIVIDER = null
export type MenuEntry = MenuItem | typeof DIVIDER
export interface MenuSubmenu {
  label: string
  disabled?: boolean
  rows: MenuRow[]
}
export type MenuRow = MenuAction | MenuSubmenu | typeof DIVIDER
export function isSubmenu(row: MenuRow): row is MenuSubmenu {
  return row !== DIVIDER && 'rows' in row
}
export function walkableRows(rows: readonly MenuRow[]): number[] {
  const out: number[] = []
  for (const [index, row] of rows.entries()) {
    if (row !== DIVIDER && !row.disabled) out.push(index)
  }
  return out
}
export interface MenuGroup {
  id: string
  label: string
  rows: MenuRow[]
}
