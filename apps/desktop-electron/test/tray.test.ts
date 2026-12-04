import { expect, it, vi } from 'vitest'
import type { MenuItemConstructorOptions } from 'electron'

const trays: {
  heard: Map<string, () => void>
  shown: unknown[]
  destroyed: boolean
}[] = []
const menus: MenuItemConstructorOptions[][] = []
vi.mock('electron', () => ({
  Menu: { buildFromTemplate: (rows: MenuItemConstructorOptions[]) => menus.push(rows) },
  Tray: class {
    heard = new Map<string, () => void>()
    shown: unknown[] = []
    destroyed = false
    constructor() {
      trays.push(this)
    }
    on(kind: string, run: () => void): void {
      this.heard.set(kind, run)
    }
    popUpContextMenu(menu: unknown): void {
      this.shown.push(menu)
    }
    destroy(): void {
      this.destroyed = true
    }
    setToolTip = vi.fn()
    setIgnoreDoubleClickEvents = vi.fn()
  },
  nativeImage: {
    createFromPath: () => ({}),
    createFromBuffer: () => ({ setTemplateImage: vi.fn() }),
  },
}))
vi.mock('node:fs', () => ({ readFileSync: () => Buffer.alloc(0) }))
const { TrayKeeper } = await import('../src/tray')
const icon = (...texts: string[]) => ({
  tooltip: 'Orden',
  rows: [...texts.map((text) => ({ id: text.toLowerCase(), text })), { id: 'line', text: null }],
})
it('keeps one icon while its rows change, opens on a click and shows the newest rows on a right click', () => {
  const picked = vi.fn()
  const keeper = new TrayKeeper(picked)
  keeper.show(icon('Open'))
  keeper.show(icon('Open', 'Stop'))
  expect(trays).toHaveLength(1)
  trays[0]?.heard.get('click')?.()
  trays[0]?.heard.get('right-click')?.()
  expect(picked.mock.calls).toEqual([[null]])
  expect(trays[0]?.shown).toEqual([2])
  menus[1]?.[1]?.click?.({} as never, undefined, {})
  expect(picked).toHaveBeenLastCalledWith('stop')
  expect(menus[1]?.[2]).toEqual({ type: 'separator' })
})
it('takes the icon away when nothing holds it, and shows a new one later', () => {
  const keeper = new TrayKeeper(vi.fn())
  keeper.show(icon('Open'))
  keeper.show(null)
  expect(trays.at(-1)?.destroyed).toBe(true)
  const had = trays.length
  keeper.show(icon('Open'))
  expect(trays).toHaveLength(had + 1)
})
