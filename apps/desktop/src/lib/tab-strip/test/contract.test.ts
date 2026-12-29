import { describe, expect, test } from 'vitest'
import { registerTabKind, tabKindParts } from '@orden/contracts'

const { tabMenus, unloadTabs } = await import('../src/api')
describe('the strip', () => {
  test('keeps its choices: unloading from the menu is off', () => {
    expect(unloadTabs.on).toBe(false)
    unloadTabs.set(true)
    expect(localStorage.getItem('orden:unload-tabs')).toBe('yes')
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
