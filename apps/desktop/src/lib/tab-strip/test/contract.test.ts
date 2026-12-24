import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { code, walk } from '../../../../test/files'
import { registerTabKind, tabKindParts } from '@orden/contracts'

const { tabMenus, unloadTabs } = await import('../src/api')
const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
describe('the module stands on its own', () => {
  test('no file under src names a feature: web pages go through the port, other kinds through the registry', () => {
    const named = walk(SRC, code).filter((file) =>
      /\/(?:web-tab|terminal|apps|online-terms)\/src\//.test(readFileSync(file, 'utf8')),
    )
    expect(named).toEqual([])
  })
})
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
