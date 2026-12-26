import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'

const { workspace } = await import('../../workspace/src/api')
const { pointerToPage } = await import('../../ui-kit/src/api')
const { Tabs } = await import('../src/api')
test('a tab the pointer rests on has its card, and none once the pointer went onto a page, though the app hears of it after', async () => {
  vi.useFakeTimers()
  const matches: (this: Element, selector: string) => boolean = Reflect.get(Element.prototype, 'matches')
  const hovers = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector) {
    return selector === ':hover' || matches.call(this, selector)
  })
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  workspace.openBlank('One', 'The first note.')
  const shown = mount(Tabs, { target: document.body, props: { paneId: workspace.panes.focusedId } })
  flushSync()
  const tab = document.querySelector('.tab')
  const send = (kind: string) => tab?.dispatchEvent(new PointerEvent(kind, { pointerType: 'mouse' }))
  const rested = async () => {
    send('pointerenter')
    await elapse(600)
    return document.querySelector('.card .name')?.textContent ?? null
  }
  expect(await rested()).toBe('One')
  send('pointerleave')
  await elapse(1000)
  expect(document.querySelector('.card')).toBeNull()
  pointerToPage(0)
  expect(await rested()).toBeNull()
  await unmount(shown)
  hovers.mockRestore()
  vi.useRealTimers()
})
