import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import { type IconNode, menu, type MenuItem } from '../../ui-kit/src/api'

const ContextMenu = (await import('./ContextMenu.svelte')).default
const ICON: IconNode = [['circle', { cx: '12', cy: '12', r: '9' }]]
let shown: Record<string, unknown> | null = null
function open(items: { label: string; icon?: typeof ICON }[]) {
  const target = document.createElement('div')
  document.body.append(target)
  shown = mount(ContextMenu, { target })
  menu.show(
    'app',
    new MouseEvent('contextmenu', { clientX: 20, clientY: 20 }),
    items.map((one) => ({ ...one, run: () => undefined }) as MenuItem),
  )
  flushSync()
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((row) => ({
    label: row.querySelector('.orden-row-label')?.textContent,
    mark: row.querySelector('svg.mark') ? 'icon' : row.querySelector('span.mark') ? 'space' : 'none',
  }))
}
afterEach(() => {
  menu.hide()
  flushSync()
  if (shown) void unmount(shown)
  shown = null
  document.body.replaceChildren()
})
describe('a menu with icons on some of its rows', () => {
  test('keeps an empty place on the rest, so every label starts in one column', () => {
    expect(open([{ label: 'Rename', icon: ICON }, { label: 'Duplicate' }, { label: 'Delete', icon: ICON }])).toEqual([
      { label: 'Rename', mark: 'icon' },
      { label: 'Duplicate', mark: 'space' },
      { label: 'Delete', mark: 'icon' },
    ])
  })
  test('and a menu with none keeps no place for one', () => {
    expect(open([{ label: 'Copy' }, { label: 'Paste' }])).toEqual([
      { label: 'Copy', mark: 'none' },
      { label: 'Paste', mark: 'none' },
    ])
  })
})
