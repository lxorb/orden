import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { registerTabKind, tabKindParts } from '@orden/contracts'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => held.get(key) ?? null,
  setItem: (key: string, value: string) => void held.set(key, value),
  removeItem: (key: string) => void held.delete(key),
  key: (index: number) => [...held.keys()][index] ?? null,
  get length() {
    return held.size
  },
  clear: () => held.clear(),
})
const { tabMenus, unloadTabs } = await import('../src/api')
const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
  })
}
describe('the module stands on its own', () => {
  test('no file under src names a feature: web pages go through the port, other kinds through the registry', () => {
    const named = sources(SRC).filter((file) =>
      /\/(?:web-tab|terminal|apps|online-terms)\/src\//.test(readFileSync(file, 'utf8')),
    )
    expect(named).toEqual([])
  })
})
describe('the strip', () => {
  test('keeps its choices: unloading from the menu is off', () => {
    expect(unloadTabs.on).toBe(false)
    unloadTabs.set(true)
    expect(held.get('orden:unload-tabs')).toBe('yes')
  })
})
describe('the tab menu', () => {
  test('loads the parts a kind registered before it is drawn', async () => {
    const parts = { menu: () => [{ label: 'Open another', icon: [], run: () => undefined }, null] }
    const unregister = registerTabKind('terminal', () => Promise.resolve(parts))
    expect(tabKindParts('terminal')).not.toBe(parts)
    const menus = await tabMenus('terminal')
    expect(typeof menus.tabMenu).toBe('function')
    expect(tabKindParts('terminal')).toBe(parts)
    unregister()
  })
})
