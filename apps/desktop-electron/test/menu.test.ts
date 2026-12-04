import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { MenuItem, MenuItemConstructorOptions } from 'electron'
import type { MenuRow } from '../src/wire'

const built: { rows: MenuItemConstructorOptions[]; items: Map<string, { enabled: boolean; checked: boolean }> }[] = []
vi.mock('electron', () => ({
  Menu: {
    buildFromTemplate: (rows: MenuItemConstructorOptions[]) => {
      const items = new Map<string, { enabled: boolean; checked: boolean }>()
      const walk = (all: MenuItemConstructorOptions[]): void => {
        for (const one of all) {
          if (one.id) items.set(one.id, { enabled: one.enabled ?? true, checked: one.checked ?? false })
          if (Array.isArray(one.submenu)) walk(one.submenu)
        }
      }
      walk(rows)
      const menu = { rows, items, getMenuItemById: (id: string) => items.get(id) ?? null }
      built.push(menu)
      return menu
    },
    setApplicationMenu: vi.fn(),
  },
}))
const { MenuBar, ROLES, switchesBetween, templateOf } = await import('../src/menu')
const RUST = readFileSync(
  join(import.meta.dirname, '..', '..', 'desktop', 'src-tauri', 'linux', 'tauri-runtime-electron', 'src', 'wire.rs'),
  'utf8',
)
const item = (over: Partial<Extract<MenuRow, { kind: 'item' }>> = {}): MenuRow => ({
  kind: 'item',
  id: 'main/view.1',
  text: 'Reading',
  enabled: true,
  checked: false,
  ...over,
})
const bar = (...rows: MenuRow[]): MenuRow[] => [{ kind: 'submenu', id: 'main/view', text: 'View', enabled: true, rows }]
const hands = () => ({ picked: vi.fn(), quit: vi.fn() })
describe('the rows of the menu bar', () => {
  it('know every item of the system the runtime can name', () => {
    const body = /pub enum SystemItem \{([\s\S]*?)\n\}/.exec(RUST)?.[1] ?? ''
    const named = [...body.matchAll(/^ {4}([A-Z]\w*)/gm)].map(([, one = '']) =>
      one.replace(/(?<!^)[A-Z]/g, (letter) => `-${letter}`).toLowerCase(),
    )
    expect([...Object.keys(ROLES), 'separator', 'quit'].sort()).toEqual(named.sort())
  })
  it('say which row was picked, and a tick waits for the page', () => {
    const said = hands()
    const row = templateOf([item()], said)[0]!
    const clicked = { checked: true } as MenuItem
    row.click?.(clicked, undefined, {})
    expect(said.picked).toHaveBeenCalledWith('main/view.1')
    expect(clicked.checked).toBe(false)
  })
  it('say whether quitting was a key', () => {
    const said = hands()
    const row = templateOf([{ kind: 'system', id: 'q', item: 'quit', text: 'Quit Orden' }], said)[0]!
    row.click?.({} as MenuItem, undefined, { triggeredByAccelerator: true })
    row.click?.({} as MenuItem, undefined, {})
    expect(said.quit.mock.calls).toEqual([[true], [false]])
    expect(row.accelerator).toBe('Cmd+Q')
  })
})
describe('a change of the menu bar', () => {
  it('is a switch where only what can be switched in place differs', () => {
    expect(switchesBetween(bar(item()), bar(item({ enabled: false, checked: true })))).toEqual([
      { id: 'main/view.1', enabled: false, checked: true },
    ])
    expect(switchesBetween(bar(item()), bar(item()))).toEqual([])
  })
  it('is a new bar where anything else does', () => {
    expect(switchesBetween(bar(item()), bar(item({ text: 'Read' })))).toBeNull()
    expect(switchesBetween(bar(item()), bar(item({ accelerator: 'Cmd+E' })))).toBeNull()
    expect(switchesBetween(bar(item()), bar(item(), item({ id: 'main/view.2' })))).toBeNull()
    expect(switchesBetween(bar(item()), bar({ kind: 'system', id: 'main/view.1', item: 'copy' }))).toBeNull()
  })
  it('keeps the bar that is shown where it can', () => {
    const menu = new MenuBar(hands())
    menu.show(bar(item()))
    menu.show(bar(item({ checked: true })))
    expect(built).toHaveLength(1)
    expect(built[0]?.items.get('main/view.1')?.checked).toBe(true)
    menu.show(bar(item({ checked: true, text: 'Read' })))
    expect(built).toHaveLength(2)
  })
})
