import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'

const { workspace } = await import('../../workspace/src/api')
const { pointerToPage } = await import('../../ui-kit/src/api')
const { iconTabs, Tabs } = await import('../src/api')
const matches: (this: Element, selector: string) => boolean = Reflect.get(Element.prototype, 'matches')
let strip: ReturnType<typeof mount>
let under: Element | null = null
let focused: Element | null = null
beforeEach(() => {
  vi.useFakeTimers()
  iconTabs.set(false)
  workspace.tabs = []
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector) {
    if (selector === ':hover') return this.contains(under)
    return selector === ':focus-visible' ? this === focused : matches.call(this, selector)
  })
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  workspace.openBlank('One', 'The first note.')
  workspace.openBlank('Two', 'The second note.')
  strip = mount(Tabs, { target: document.body, props: { paneId: workspace.panes.focusedId } })
  flushSync()
})
afterEach(async () => {
  await rest(null)
  await unmount(strip)
  vi.restoreAllMocks()
  vi.useRealTimers()
})
const part = (at: number, inside: string) => {
  const found = document.querySelectorAll('.tab')[at]?.querySelector(inside)
  if (!found) throw new Error(`no ${inside} in tab ${at}`)
  return found
}
async function rest(on: Element | null, ms = 600) {
  const before = under
  under = on
  const send = (to: Element, kind: string, bubbles: boolean) =>
    to.dispatchEvent(new PointerEvent(kind, { pointerType: 'mouse', bubbles }))
  for (let one = before; one && !one.contains(on); one = one.parentElement) send(one, 'pointerleave', false)
  if (on) send(on, 'pointerover', true)
  for (let one = on; one && !one.contains(before); one = one.parentElement) send(one, 'pointerenter', false)
  await elapse(ms)
}
const bubbles = () => [
  document.querySelector('.card .name')?.textContent ?? null,
  document.querySelector('[role=tooltip] .label')?.textContent ?? null,
]
test('a part of the tab with a tip of its own shows that tip alone, and the card is back beside it', async () => {
  await rest(part(0, '.shut'))
  expect(bubbles()).toEqual([null, 'Close'])
  await rest(part(0, '.label'))
  expect(bubbles()).toEqual(['One', null])
  await rest(part(0, '.shut svg'), 300)
  expect(bubbles()).toEqual([null, null])
  await elapse(300)
  expect(bubbles()).toEqual([null, 'Close'])
})
test('a mark in the tab says its name in a tip of its own, and no card stands beside it', async () => {
  await rest(part(0, '.label'))
  expect(bubbles()).toEqual(['One', null])
  await rest(part(0, '.orden-unsaved'))
  expect(bubbles()).toEqual([null, 'Unsaved'])
})
test('a tab that was pressed stays without a card while the pointer is in it, wherever the keyboard goes', async () => {
  const pick = part(0, '.pick')
  focused = pick
  pick.dispatchEvent(new FocusEvent('focus'))
  await rest(part(0, '.label'))
  expect(bubbles()).toEqual(['One', null])
  part(0, '.label').dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true }))
  focused = null
  pick.dispatchEvent(new FocusEvent('blur'))
  for (const inside of ['.mark', '.shut', '.label']) await rest(part(0, inside))
  expect(bubbles()).toEqual([null, null])
  await rest(null)
  await rest(part(0, '.label'))
  expect(bubbles()).toEqual(['One', null])
})
test('the card the keyboard brought to another tab stays while the pointer moves inside its own', async () => {
  await rest(part(0, '.label'))
  focused = part(1, '.pick')
  focused.dispatchEvent(new FocusEvent('focus'))
  await elapse(100)
  expect(bubbles()).toEqual(['Two', null])
  await rest(part(0, '.mark'))
  expect(bubbles()).toEqual(['Two', null])
  focused.dispatchEvent(new FocusEvent('blur'))
})
test('the card goes on to the next tab when the pointer only passes over the cross between them', async () => {
  await rest(part(0, '.label'))
  await rest(part(0, '.shut'), 50)
  expect(bubbles()).toEqual(['One', null])
  await rest(part(1, '.label'), 50)
  expect(bubbles()).toEqual(['Two', null])
})
test('the keyboard brings no card up beside a tip the pointer rests on', async () => {
  await rest(part(0, '.shut'))
  focused = part(1, '.pick')
  focused.dispatchEvent(new FocusEvent('focus'))
  await elapse(600)
  expect(bubbles()).toEqual([null, 'Close'])
  await rest(null)
  focused.dispatchEvent(new FocusEvent('focus'))
  await elapse(100)
  expect(bubbles()).toEqual(['Two', null])
  focused.dispatchEvent(new FocusEvent('blur'))
})
test('a tab the pointer rests on has its card, and none once the pointer went onto a page, though the app hears of it after', async () => {
  await rest(part(0, '.label'))
  expect(bubbles()).toEqual(['One', null])
  await rest(null, 1000)
  expect(bubbles()).toEqual([null, null])
  pointerToPage(0)
  await rest(part(0, '.label'))
  expect(bubbles()).toEqual([null, null])
})
