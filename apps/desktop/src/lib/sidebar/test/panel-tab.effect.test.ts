import { registerSidebarPart } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { Sidebar } from '../src/api'

test('a double press on the icon of a panel opens it as its tab, and one press only shows it', () => {
  const toTab = vi.fn(() => Promise.resolve())
  const taken = registerSidebarPart({ id: 'tasks', toTab })
  const target = document.body.appendChild(document.createElement('div'))
  const drawn = mount(Sidebar, { target, props: { side: 'right' as const } })
  flushSync()
  const icon = target.querySelector<HTMLElement>('[role=tab][data-tab=tasks]')
  icon?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
  flushSync()
  expect(icon?.ariaSelected).toBe('true')
  expect(toTab).not.toHaveBeenCalled()
  icon?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }))
  expect(toTab).toHaveBeenCalledOnce()
  void unmount(drawn)
  target.remove()
  taken()
})
