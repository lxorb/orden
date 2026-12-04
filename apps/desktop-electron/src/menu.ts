import { Menu } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import type { MenuRow, SystemItem } from './wire'

type Role = NonNullable<MenuItemConstructorOptions['role']>
export const ROLES: Readonly<Record<Exclude<SystemItem, 'separator' | 'quit'>, Role>> = {
  copy: 'copy',
  cut: 'cut',
  paste: 'paste',
  'select-all': 'selectAll',
  undo: 'undo',
  redo: 'redo',
  minimize: 'minimize',
  maximize: 'zoom',
  fullscreen: 'togglefullscreen',
  hide: 'hide',
  'hide-others': 'hideOthers',
  'show-all': 'unhide',
  'close-window': 'close',
  about: 'about',
  services: 'services',
  'bring-all-to-front': 'front',
}
export interface Hands {
  picked: (id: string) => void
  quit: (byKey: boolean) => void
}
export function templateOf(rows: readonly MenuRow[], hands: Hands): MenuItemConstructorOptions[] {
  return rows.map((row): MenuItemConstructorOptions => {
    if (row.kind === 'submenu')
      return {
        id: row.id,
        label: row.text,
        enabled: row.enabled,
        submenu: templateOf(row.rows, hands),
        ...(row.role ? { role: row.role } : {}),
      }
    if (row.kind === 'item')
      return {
        id: row.id,
        label: row.text,
        enabled: row.enabled,
        ...(row.checked === undefined ? {} : { type: 'checkbox', checked: row.checked }),
        ...(row.accelerator === undefined ? {} : { accelerator: row.accelerator }),
        click: (item) => {
          if (row.checked !== undefined) item.checked = !item.checked
          hands.picked(row.id)
        },
      }
    if (row.item === 'separator') return { type: 'separator' }
    const label = row.text === undefined ? {} : { label: row.text }
    if (row.item === 'quit')
      return {
        ...label,
        accelerator: 'Cmd+Q',
        click: (_item, _window, event) => {
          hands.quit(event.triggeredByAccelerator === true)
        },
      }
    return { ...label, role: ROLES[row.item] }
  })
}
export interface Switch {
  id: string
  enabled: boolean
  checked: boolean | undefined
}
export function switchesBetween(before: readonly MenuRow[], after: readonly MenuRow[]): Switch[] | null {
  if (before.length !== after.length) return null
  const found: Switch[] = []
  for (const [at, now] of after.entries()) {
    const was = before[at]
    if (was?.kind !== now.kind || was.id !== now.id || was.text !== now.text) return null
    if (was.kind === 'system' || now.kind === 'system') {
      if (was.kind !== 'system' || now.kind !== 'system' || was.item !== now.item) return null
      continue
    }
    if (was.kind === 'submenu' || now.kind === 'submenu') {
      if (was.kind !== 'submenu' || now.kind !== 'submenu' || was.role !== now.role) return null
      const inside = switchesBetween(was.rows, now.rows)
      if (!inside) return null
      found.push(...inside)
      if (was.enabled !== now.enabled) found.push({ id: now.id, enabled: now.enabled, checked: undefined })
      continue
    }
    if (was.accelerator !== now.accelerator || (was.checked === undefined) !== (now.checked === undefined)) return null
    if (was.enabled !== now.enabled || was.checked !== now.checked)
      found.push({ id: now.id, enabled: now.enabled, checked: now.checked })
  }
  return found
}
export class MenuBar {
  readonly #hands: Hands
  #rows: readonly MenuRow[] = []
  #menu: Menu | null = null
  constructor(hands: Hands) {
    this.#hands = hands
  }
  show(rows: readonly MenuRow[]): void {
    const switches = this.#menu ? switchesBetween(this.#rows, rows) : null
    this.#rows = rows
    if (!this.#menu || !switches) {
      this.#menu = Menu.buildFromTemplate(templateOf(rows, this.#hands))
      Menu.setApplicationMenu(this.#menu)
      return
    }
    for (const one of switches) {
      const item = this.#menu.getMenuItemById(one.id)
      if (!item) continue
      item.enabled = one.enabled
      if (one.checked !== undefined) item.checked = one.checked
    }
  }
}
